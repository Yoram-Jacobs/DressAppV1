/**
 * apps/mobile/src/screens/me/PricingScreen.tsx
 *
 * Full-featured Pricing & AI Credit Operations Screen — 100% parity with Web Pricing.jsx.
 * Features:
 *   - Terminology: Free, Manager, Professional
 *   - Monthly / Annual subscription billing toggle with -20% discount badge
 *   - One-time AI Credit Top-Up packages (Starter, Power, Studio)
 *   - Integration with production Atzmai Payment gateway
 *   - 13-language i18next support with zero hardcoded text
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Linking,
  I18nManager,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { LanguagePicker } from '@mobile/components/LanguagePicker';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { api } from '@mobile/lib/api';
import {
  PLAN_CONFIG,
  CREDIT_PACK_CONFIG,
  formatPlanPrice,
  getTierDisplayPrice,
} from '@dressapp/api-client';

export function PricingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const navigation = useNavigation<any>();

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [creditBalance, setCreditBalance] = useState<number>(0);
  const [currentTier, setCurrentTier] = useState<string>('free');
  const [isSubActive, setIsSubActive] = useState<boolean>(false);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);

  useEffect(() => {
    (api as any).getMe?.().then((me: any) => {
      if (me) {
        if (me.credits != null) setCreditBalance(me.credits);
        const sub = me.subscription || {};
        const isActive = Boolean(sub.is_active);
        setIsSubActive(isActive);
        const effectiveTier = (isActive && sub.tier && sub.tier !== 'free')
          ? sub.tier.toLowerCase()
          : (me.subscription_tier || 'free').toLowerCase();
        setCurrentTier(effectiveTier);
      }
    }).catch(() => {});
  }, []);

  const handleSubscribe = async (tierKey: string) => {
    setLoadingAction(tierKey);
    try {
      const res = await (api as any).createSubscription?.({
        tier: tierKey,
        plan_type: billingCycle === 'annual' ? 'yearly' : 'monthly',
        return_url: 'dressapp://pricing?sub_status=success',
        cancel_url: 'dressapp://pricing?sub_status=cancelled',
      });
      if (res?.approve_url) {
        await Linking.openURL(res.approve_url);
      } else {
        Alert.alert(t('common.error', { defaultValue: 'Error' }), t('pricing.errorRedirect', { defaultValue: 'Could not obtain checkout URL.' }));
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      const msg = typeof detail === 'string' ? detail : detail?.message || err?.message || t('pricing.subscribeError', { defaultValue: 'Failed to initiate subscription.' });
      Alert.alert(t('common.error', { defaultValue: 'Error' }), msg);
    } finally {
      setLoadingAction(null);
    }
  };

  const handleBuyCredits = async (packKey: '10' | '50' | '100') => {
    setLoadingAction(`pack_${packKey}`);
    try {
      const res = await (api as any).aiCreditsPurchase?.({
        pack: packKey,
        currency: 'USD',
        return_url: 'dressapp://pricing?credit_status=success',
        cancel_url: 'dressapp://pricing?credit_status=cancel',
      });
      if (res?.approve_url) {
        await Linking.openURL(res.approve_url);
      } else {
        Alert.alert(
          t('common.error', { defaultValue: 'Error' }),
          t('pricing.purchasePackError', { defaultValue: 'Could not start checkout for credit pack.' })
        );
      }
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      const msg = typeof detail === 'string' ? detail : detail?.message || err?.message || t('pricing.purchasePackError', { defaultValue: 'Failed to purchase credit pack.' });
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        msg
      );
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top']}>
      {/* ── Top Bar ─────────────────────────────────────────────────── */}
      <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
        >
          <Lucide.ArrowLeft size={20} color={colors.foreground} />
        </TouchableOpacity>
        <Text style={[styles.topTitle, { color: colors.foreground }]}>
          {t('pricing.title', { defaultValue: 'Plans & AI Credits' })}
        </Text>
        <LanguagePicker testIdSuffix="pricing" />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* ── User Balance Hero Card ─────────────────────────────────── */}
        <View style={[styles.balanceCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.balanceInfo}>
            <Text style={[styles.balanceLabel, { color: colors.mutedFg }]}>
              {t('pricing.currentBalance', { defaultValue: 'YOUR MEMBERSHIP' })}
            </Text>
            <Text style={[styles.balanceVal, { color: isSubActive ? '#EAB308' : colors.accent }]}>
              {t(`pricing.tier.${currentTier}`, { defaultValue: currentTier.toUpperCase() })}{' '}
              {isSubActive && <Text style={{ fontSize: 14, color: colors.mutedFg }}>({t('profile.active', { defaultValue: 'Active' })})</Text>}
            </Text>
          </View>
          <View style={[styles.tierBadge, { backgroundColor: isSubActive ? 'rgba(234, 179, 8, 0.15)' : colors.secondary }]}>
            <Lucide.Crown size={14} color={isSubActive ? '#EAB308' : colors.accent} />
            <Text style={[styles.tierBadgeText, { color: isSubActive ? '#EAB308' : colors.foreground }]}>
              {t(`pricing.tier.${currentTier}`, { defaultValue: currentTier.toUpperCase() })}
            </Text>
          </View>
        </View>

        {/* ── Billing Cycle Switcher ──────────────────────────────────── */}
        <View style={[styles.cycleSwitcher, { backgroundColor: colors.secondary }]}>
          <TouchableOpacity
            style={[styles.cycleBtn, billingCycle === 'monthly' && { backgroundColor: colors.card }]}
            onPress={() => setBillingCycle('monthly')}
          accessibilityRole="button" >
            <Text style={[styles.cycleText, { color: billingCycle === 'monthly' ? colors.foreground : colors.mutedFg }]}>
              {t('pricing.monthlyBilling', { defaultValue: 'Monthly' })}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.cycleBtn, billingCycle === 'annual' && { backgroundColor: colors.card }]}
            onPress={() => setBillingCycle('annual')}
          accessibilityRole="button" >
            <Text style={[styles.cycleText, { color: billingCycle === 'annual' ? colors.foreground : colors.mutedFg }]}>
              {t('pricing.annualBilling', { defaultValue: 'Annual' })} ({t('pricing.savePercent', { defaultValue: '-20%' })})
            </Text>
          </TouchableOpacity>
        </View>

        {/* ── Subscription Tiers ──────────────────────────────────────── */}
        <Text style={[styles.sectionTitle, { color: colors.mutedFg }]}>
          {t('pricing.membershipPlans', { defaultValue: 'MEMBERSHIP PLANS' })}
        </Text>

        {/* Tier 1: Free */}
        <View
          style={[
            styles.planCard,
            { backgroundColor: colors.card, borderColor: currentTier === 'free' ? colors.accent : colors.border },
          ]}
        >
          {currentTier === 'free' && (
            <View style={[styles.currentPlanBadge, { backgroundColor: colors.secondary }]}>
              <Text style={[styles.currentPlanBadgeText, { color: colors.foreground }]}>
                {t('pricing.currentPlan', { defaultValue: 'Current Plan' })}
              </Text>
            </View>
          )}
          <Text style={[styles.planName, { color: colors.foreground }]}>
            {t('pricing.tier.free', { defaultValue: 'Free' })}
          </Text>
          <Text style={[styles.planPrice, { color: colors.foreground }]}>$0</Text>
          <Text style={[styles.planDesc, { color: colors.mutedFg }]}>
            {t('pricing.freeDesc', { defaultValue: 'Up to 100 garments, daily styling & closet management.' })}
          </Text>
          <View style={styles.featureList}>
            <Text style={[styles.featureItem, { color: colors.mutedFg }]}>
              ✕ {t('pricing.mobileBullets.freeNoTouchups', { defaultValue: 'No photo reshoots or touch-ups' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.freeClosetLimit', { defaultValue: '100 closet items (up to 150 with invites)' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.freeDailyRequests', { defaultValue: '10 free daily styling requests' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.freeBgCleanup', { defaultValue: 'Background cleanup and auto-tagging' })}
            </Text>
          </View>
        </View>

        {/* Tier 2: Manager (Popular) */}
        {(() => {
          const isAnnual = billingCycle === 'annual';
          const managerDisplay = getTierDisplayPrice('manager', isAnnual);
          const managerEffectiveMonthly = isAnnual
            ? formatPlanPrice(PLAN_CONFIG.manager.annual_price / 12)
            : managerDisplay.priceStr;
          const managerAnnualRaw = String(PLAN_CONFIG.manager.annual_price);
          const managerMonthlyRaw = managerDisplay.rawAmount;
          return (
        <View
          style={[
            styles.planCard,
            styles.popularCard,
            {
              backgroundColor: colors.card,
              borderColor: currentTier === 'manager' && isSubActive ? '#EAB308' : colors.accent,
            },
          ]}
        >
          <View
            style={[
              styles.popularBadge,
              { backgroundColor: currentTier === 'manager' && isSubActive ? '#EAB308' : colors.accent },
            ]}
          >
            <Text style={styles.popularBadgeText}>
              {currentTier === 'manager' && isSubActive
                ? t('pricing.activeStatus', { defaultValue: 'YOUR ACTIVE PLAN' })
                : t('pricing.popular', { defaultValue: 'MOST POPULAR' })}
            </Text>
          </View>
          <Text style={[styles.planName, { color: colors.foreground }]}>
            {t('pricing.tier.manager', { defaultValue: 'Manager' })}
          </Text>
          <Text style={[styles.planPrice, { color: colors.foreground }]}>
            {managerEffectiveMonthly}
            <Text style={styles.perMonth}> {t('pricing.perMonth', { defaultValue: '/mo' })}</Text>
          </Text>
          <Text style={[styles.planDesc, { color: colors.mutedFg }]}>
            {isAnnual
              ? t('pricing.billedAnnually', { price: managerAnnualRaw, defaultValue: `billed annually ($${managerAnnualRaw})` })
              : t('pricing.billedMonthly', { price: managerMonthlyRaw, defaultValue: `billed monthly ($${managerMonthlyRaw})` })}
          </Text>
          <View style={styles.featureList}>
            <Text style={[styles.featureItem, { color: colors.foreground, fontFamily: fonts.bodyBold }]}>
              ✓ {t('pricing.mobileBullets.paidTouchups', { defaultValue: 'Photo touch-ups and reshoots' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.paidMonthlyCredits', { count: PLAN_CONFIG.manager.monthly_credits, defaultValue: `${PLAN_CONFIG.manager.monthly_credits} AI credits / month (not cumulative)` })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.managerCloset', { defaultValue: 'Unlimited closet items and suitcases' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.managerDaily', { defaultValue: 'Unlimited daily styling requests' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.managerTrendScout', { defaultValue: 'Full Trend Scout and local fashion news' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.managerScheduler', { defaultValue: 'Automatic morning outfit scheduler' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.managerImport', { defaultValue: 'Import wardrobe from other apps' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.managerMarketplace', { defaultValue: 'Rent and sell on the marketplace' })}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.upgradeBtn,
              {
                backgroundColor: currentTier === 'manager' && isSubActive ? colors.secondary : colors.accent,
              },
            ]}
            onPress={() => handleSubscribe('manager')}
            disabled={currentTier === 'manager' && isSubActive || Boolean(loadingAction)}
          accessibilityRole="button" >
            {loadingAction === 'manager' ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <Text
                style={[
                  styles.upgradeBtnText,
                  currentTier === 'manager' && isSubActive && { color: colors.foreground },
                ]}
              >
                {currentTier === 'manager' && isSubActive
                  ? t('pricing.currentActivePlan', { defaultValue: 'Active Plan' })
                  : t('pricing.upgradeManager', { defaultValue: 'Upgrade to Manager' })}
              </Text>
            )}
          </TouchableOpacity>
        </View>
          );
        })()}

        {/* Tier 3: Professional */}
        {(() => {
          const isAnnual = billingCycle === 'annual';
          const proDisplay = getTierDisplayPrice('professional', isAnnual);
          const proEffectiveMonthly = isAnnual
            ? formatPlanPrice(PLAN_CONFIG.professional.annual_price / 12)
            : proDisplay.priceStr;
          const proAnnualRaw = String(PLAN_CONFIG.professional.annual_price);
          const proMonthlyRaw = proDisplay.rawAmount;
          return (
        <View
          style={[
            styles.planCard,
            {
              backgroundColor: colors.card,
              borderColor: currentTier === 'professional' && isSubActive ? '#EAB308' : colors.border,
            },
          ]}
        >
          {currentTier === 'professional' && isSubActive && (
            <View style={[styles.popularBadge, { backgroundColor: '#EAB308' }]}>
              <Text style={styles.popularBadgeText}>
                {t('pricing.activeStatus', { defaultValue: 'YOUR ACTIVE PLAN' })}
              </Text>
            </View>
          )}
          <Text style={[styles.planName, { color: colors.foreground }]}>
            {t('pricing.tier.professional', { defaultValue: 'Professional' })}
          </Text>
          <Text style={[styles.planPrice, { color: colors.foreground }]}>
            {proEffectiveMonthly}
            <Text style={styles.perMonth}> {t('pricing.perMonth', { defaultValue: '/mo' })}</Text>
          </Text>
          <Text style={[styles.planDesc, { color: colors.mutedFg }]}>
            {isAnnual
              ? t('pricing.billedAnnually', { price: proAnnualRaw, defaultValue: `billed annually ($${proAnnualRaw})` })
              : t('pricing.billedMonthly', { price: proMonthlyRaw, defaultValue: `billed monthly ($${proMonthlyRaw})` })}
          </Text>
          <View style={styles.featureList}>
            <Text style={[styles.featureItem, { color: colors.foreground, fontFamily: fonts.bodyBold }]}>
              ✓ {t('pricing.mobileBullets.paidTouchups', { defaultValue: 'Photo touch-ups and reshoots' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.paidMonthlyCredits', { count: PLAN_CONFIG.professional.monthly_credits, defaultValue: `${PLAN_CONFIG.professional.monthly_credits} AI credits / month (not cumulative)` })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.proEverythingManager', { defaultValue: 'Everything in Manager tier' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.proVerifiedBadge', { defaultValue: 'Verified Stylist Directory badge' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.proAdCampaigns', { defaultValue: 'Create and manage ad campaigns ($1/day fee)' })}
            </Text>
            <Text style={[styles.featureItem, { color: colors.foreground }]}>
              ✓ {t('pricing.mobileBullets.proPrioritySupport', { defaultValue: 'Priority support and custom lookbooks' })}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.upgradeBtn,
              {
                backgroundColor: currentTier === 'professional' && isSubActive ? colors.secondary : colors.primary,
              },
            ]}
            onPress={() => handleSubscribe('professional')}
            disabled={currentTier === 'professional' && isSubActive || Boolean(loadingAction)}
          accessibilityRole="button" >
            {loadingAction === 'professional' ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <Text
                style={[
                  styles.upgradeBtnText,
                  { color: currentTier === 'professional' && isSubActive ? colors.foreground : colors.primaryFg },
                ]}
              >
                {currentTier === 'professional' && isSubActive
                  ? t('pricing.currentActivePlan', { defaultValue: 'Active Plan' })
                  : t('pricing.upgradeProfessional', { defaultValue: 'Get Professional' })}
              </Text>
            )}
          </TouchableOpacity>
        </View>
          );
        })()}

        {/* ── One-Time Credit Packs ─────────────────────────────────── */}
        <Text style={[styles.sectionTitle, { color: colors.mutedFg }]}>
          {t('pricing.creditPacks', { defaultValue: 'ONE-TIME CREDIT PACKS' })}
        </Text>

        <View style={styles.packsRow}>
          {/* Pack 1 */}
          <TouchableOpacity
            style={[styles.packCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            disabled={Boolean(loadingAction)}
            onPress={() => handleBuyCredits('10')}
          accessibilityRole="button" >
            <Text style={[styles.packAmount, { color: colors.accent }]}>+10</Text>
            <Text style={[styles.packName, { color: colors.foreground }]}>{t('pricing.starterPack', { defaultValue: 'Starter' })}</Text>
            <Text style={[styles.packPrice, { color: colors.mutedFg }]}>${CREDIT_PACK_CONFIG[0].price_usd.toFixed(2)}</Text>
          </TouchableOpacity>

          {/* Pack 2 */}
          <TouchableOpacity
            style={[styles.packCard, { backgroundColor: colors.card, borderColor: colors.accent, borderWidth: 2 }]}
            disabled={Boolean(loadingAction)}
            onPress={() => handleBuyCredits('50')}
          accessibilityRole="button" >
            <Text style={[styles.packAmount, { color: colors.accent }]}>+50</Text>
            <Text style={[styles.packName, { color: colors.foreground }]}>{t('pricing.powerPack', { defaultValue: 'Power' })}</Text>
            <Text style={[styles.packPrice, { color: colors.mutedFg }]}>${CREDIT_PACK_CONFIG[1].price_usd.toFixed(2)}</Text>
          </TouchableOpacity>

          {/* Pack 3 */}
          <TouchableOpacity
            style={[styles.packCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            disabled={Boolean(loadingAction)}
            onPress={() => handleBuyCredits('100')}
          accessibilityRole="button" >
            <Text style={[styles.packAmount, { color: colors.accent }]}>+100</Text>
            <Text style={[styles.packName, { color: colors.foreground }]}>{t('pricing.studioPack', { defaultValue: 'Studio' })}</Text>
            <Text style={[styles.packPrice, { color: colors.mutedFg }]}>${CREDIT_PACK_CONFIG[2].price_usd.toFixed(2)}</Text>
          </TouchableOpacity>
        </View>

        {/* ── Feature Comparison Table ─────────────────────────────────── */}
        <Text style={[styles.sectionTitle, { color: colors.mutedFg }]}>
          {t('pricing.featureComparisonHeader', { defaultValue: 'COMPARE PLAN FEATURES' })}
        </Text>

        <View style={[styles.compareTable, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {/* Header row */}
          <View style={[styles.compareRow, styles.compareHeaderRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.compareColHeader, { flex: 2, color: colors.mutedFg }]}>
              {t('pricing.compareFeatureCol', { defaultValue: 'Feature' })}
            </Text>
            <Text style={[styles.compareColHeader, { flex: 1, textAlign: 'center', color: colors.mutedFg }]}>
              {t('pricing.tier.free', { defaultValue: 'Free' })}
            </Text>
            <Text style={[styles.compareColHeader, { flex: 1.2, textAlign: 'center', color: colors.accent }]}>
              {t('pricing.tier.manager', { defaultValue: 'Manager' })}
            </Text>
            <Text style={[styles.compareColHeader, { flex: 1, textAlign: 'center', color: colors.foreground }]}>
              {t('pricing.tier.pro', { defaultValue: 'Pro' })}
            </Text>
          </View>

          {/* Row 1: Photo Touch-Ups */}
          <View style={[styles.compareRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.compareFeatureLabel, { flex: 2, color: colors.foreground }]}>
              {t('pricing.features.generativeInpainting', { defaultValue: 'Photo touch-ups and reshoots' })}
            </Text>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.X size={14} color="#EF4444" /></View>
            <View style={{ flex: 1.2, alignItems: 'center' }}><Lucide.Check size={14} color="#10B981" /></View>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.Check size={14} color="#10B981" /></View>
          </View>

          {/* Row 3: Closet Items */}
          <View style={[styles.compareRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.compareFeatureLabel, { flex: 2, color: colors.foreground }]}>
              {t('pricing.features.closetLimit', { defaultValue: 'Closet Items' })}
            </Text>
            <Text style={[styles.compareValText, { flex: 1, textAlign: 'center', color: colors.mutedFg }]}>100-150</Text>
            <Text style={[styles.compareValText, { flex: 1.2, textAlign: 'center', color: colors.foreground }]}>∞</Text>
            <Text style={[styles.compareValText, { flex: 1, textAlign: 'center', color: colors.foreground }]}>∞</Text>
          </View>

          {/* Row 4: Daily AI Operations */}
          <View style={[styles.compareRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.compareFeatureLabel, { flex: 2, color: colors.foreground }]}>
              {t('pricing.features.dailyLimit', { defaultValue: 'Daily AI Limit' })}
            </Text>
            <Text style={[styles.compareValText, { flex: 1, textAlign: 'center', color: colors.mutedFg }]}>
              {t('pricing.perDay', { defaultValue: '10 / day' })}
            </Text>
            <Text style={[styles.compareValText, { flex: 1.2, textAlign: 'center', color: colors.foreground }]}>∞</Text>
            <Text style={[styles.compareValText, { flex: 1, textAlign: 'center', color: colors.foreground }]}>∞</Text>
          </View>

          {/* Row 5: Trend Scout */}
          <View style={[styles.compareRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.compareFeatureLabel, { flex: 2, color: colors.foreground }]}>
              {t('pricing.features.trendScout', { defaultValue: 'Trend Scout' })}
            </Text>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.X size={14} color="#EF4444" /></View>
            <View style={{ flex: 1.2, alignItems: 'center' }}><Lucide.Check size={14} color="#10B981" /></View>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.Check size={14} color="#10B981" /></View>
          </View>

          {/* Row 6: Wardrobe Migration */}
          <View style={[styles.compareRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.compareFeatureLabel, { flex: 2, color: colors.foreground }]}>
              {t('pricing.features.wardrobeMigration', { defaultValue: 'Wardrobe Migration' })}
            </Text>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.X size={14} color="#EF4444" /></View>
            <View style={{ flex: 1.2, alignItems: 'center' }}><Lucide.Check size={14} color="#10B981" /></View>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.Check size={14} color="#10B981" /></View>
          </View>

          {/* Row 7: Ad Campaigns */}
          <View style={styles.compareRow}>
            <Text style={[styles.compareFeatureLabel, { flex: 2, color: colors.foreground }]}>
              {t('pricing.features.campaigns', { defaultValue: 'Ad Campaigns' })}
            </Text>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.X size={14} color="#EF4444" /></View>
            <View style={{ flex: 1.2, alignItems: 'center' }}><Lucide.X size={14} color="#EF4444" /></View>
            <View style={{ flex: 1, alignItems: 'center' }}><Lucide.Check size={14} color="#10B981" /></View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
  },
  scroll: {
    padding: spacing[4],
    paddingBottom: spacing[12],
    gap: spacing[4],
  },
  balanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing[4],
    borderRadius: radii.xl,
    borderWidth: 1,
    ...shadows.sm,
  },
  balanceInfo: {
    gap: 2,
  },
  balanceLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  balanceVal: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes['2xl'],
  },
  tierBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1.5],
    borderRadius: radii.full,
  },
  tierBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  cycleSwitcher: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: radii.lg,
  },
  cycleBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing[2],
    borderRadius: radii.md,
  },
  cycleText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  sectionTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: spacing[2],
  },
  planCard: {
    padding: spacing[5],
    borderRadius: radii.xl,
    borderWidth: 1,
    gap: spacing[2.5],
    position: 'relative',
    ...shadows.sm,
  },
  popularCard: {
    borderWidth: 2,
  },
  currentPlanBadge: {
    position: 'absolute',
    top: -10,
    right: 16,
    paddingHorizontal: spacing[3],
    paddingVertical: 2,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.1)',
  },
  currentPlanBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  popularBadge: {
    position: 'absolute',
    top: -10,
    right: 16,
    paddingHorizontal: spacing[3],
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  popularBadgeText: {
    color: '#fff',
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    letterSpacing: 0.8,
  },
  planName: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.xl,
  },
  planPrice: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes['3xl'],
  },
  perMonth: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
  },
  planDesc: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: fontSizes.xs * 1.4,
  },
  featureList: {
    gap: spacing[1.5],
    marginVertical: spacing[2],
  },
  featureItem: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  upgradeBtn: {
    height: 44,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing[2],
  },
  upgradeBtnText: {
    color: '#fff',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  packsRow: {
    flexDirection: 'row',
    gap: spacing[2.5],
  },
  packCard: {
    flex: 1,
    alignItems: 'center',
    padding: spacing[3],
    borderRadius: radii.xl,
    borderWidth: 1,
    gap: 4,
    ...shadows.sm,
  },
  packAmount: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.xl,
  },
  packName: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  packPrice: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
  compareTable: {
    borderRadius: radii.xl,
    borderWidth: 1,
    overflow: 'hidden',
    ...shadows.sm,
  },
  compareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing[3],
    paddingHorizontal: spacing[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  compareHeaderRow: {
    backgroundColor: 'rgba(0, 0, 0, 0.03)',
  },
  compareColHeader: {
    fontFamily: fonts.bodyBold,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  compareFeatureLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  compareValText: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
});
