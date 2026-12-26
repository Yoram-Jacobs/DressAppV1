/**
 * apps/mobile/src/screens/auth/OnboardingScreen.tsx
 *
 * 4-step native Onboarding Walkthrough for DressApp mobile (mirrors web Onboarding.jsx):
 *   Step 1 (20%): Style, Silhouette, Color Palette, Modesty, Daily Routine & optional Pro card
 *   Step 2 (50%): Anthropometric AI Fit sliders, Skin Tone picker, live Avatar & Size Passport
 *   Step 3 (80%): Starter Capsule Picker (auto-select 4 staples, live readiness bar, category tabs)
 *   Step 4 (95%): First AI Outfit preview + Google Sign-In (guest) or Save & Enter Closet (authed)
 *
 * Uses existing `onboarding.*` i18n keys across all 13 locales and live CDN starter photos.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import Slider from '@react-native-community/slider';
import { useNavigation, useRoute } from '@react-navigation/native';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { LanguagePicker } from '@mobile/components/LanguagePicker';
import { FittedAvatarStage } from '@mobile/components/stylist/FittedAvatarStage';
import { api, tokenStore } from '@mobile/lib/api';
import { emitAuthChange, isAuthUrlConsumed, markAuthUrlConsumed } from '@mobile/lib/authEvents';
import { resetAllStores, userStore, useUserStore, closetStore } from '@mobile/lib/stores';
import { useAuthState } from '@mobile/hooks/useAuthState';
import { labelForSubCategory, labelForColor, labelForMaterial } from '@mobile/lib/taxonomy';
import {
  DEFAULT_ONBOARDING_DRAFT,
  type OnboardingDraft,
  type OnboardingDraftPatch,
  getOnboardingDraft,
  saveOnboardingDraft,
  clearOnboardingDraft,
  computeFallbackPrediction,
  getStarterCapsuleForUser,
  validateStarterSelection,
  autoSelectStarterCapsule,
  assembleStarterOutfit,
  resolveOnboardingImageUrl,
  flushOnboardingDraftToBackend,
  emitOnboardingComplete,
} from '@mobile/lib/onboarding/onboardingStore';

WebBrowser.maybeCompleteAuthSession();

const OAUTH_RETURN_URL = 'dressapp://auth/callback';

const PROGRESS_BY_STEP: Record<number, number> = {
  1: 20,
  2: 50,
  3: 80,
  4: 95,
};

const AESTHETIC_OPTIONS = [
  { id: 'minimalist', labelKey: 'onboarding.aesthetics.minimalist', defaultLabel: 'Minimalist & Clean' },
  { id: 'smart_casual', labelKey: 'onboarding.aesthetics.smartCasual', defaultLabel: 'Smart-Casual' },
  { id: 'business', labelKey: 'onboarding.aesthetics.business', defaultLabel: 'Business & Tailored Suits' },
  { id: 'traditional', labelKey: 'onboarding.aesthetics.traditional', defaultLabel: 'Cultural & Traditional' },
  { id: 'modest', labelKey: 'onboarding.aesthetics.modest', defaultLabel: 'Modest & Flowing' },
  { id: 'dresses_skirts', labelKey: 'onboarding.aesthetics.dressesSkirts', defaultLabel: 'Dresses & Midi/Maxi Skirts' },
  { id: 'relaxed', labelKey: 'onboarding.aesthetics.relaxed', defaultLabel: 'Loose & Relaxed Comfort' },
  { id: 'classic', labelKey: 'onboarding.aesthetics.classic', defaultLabel: 'Timeless Classic' },
  { id: 'streetwear', labelKey: 'onboarding.aesthetics.streetwear', defaultLabel: 'Urban & Streetwear' },
];

const PALETTE_OPTIONS = [
  { id: 'neutrals', labelKey: 'onboarding.palettes.neutrals', defaultLabel: 'Warm Neutrals', swatches: ['#F5F2EB', '#D8C8B4', '#8C7A6B', '#2C2623'] },
  { id: 'monochrome', labelKey: 'onboarding.palettes.monochrome', defaultLabel: 'Monochrome & Slate', swatches: ['#FFFFFF', '#9CA3AF', '#4B5563', '#111827'] },
  { id: 'earth_tones', labelKey: 'onboarding.palettes.earthTones', defaultLabel: 'Earth & Olive', swatches: ['#E6D5B8', '#A47551', '#4A5D4E', '#5C3A24'] },
  { id: 'jewel_tones', labelKey: 'onboarding.palettes.jewelTones', defaultLabel: 'Royal & Jewel Tones', swatches: ['#145F37', '#192D73', '#6E1926', '#D4AF37'] },
  { id: 'pastels', labelKey: 'onboarding.palettes.pastels', defaultLabel: 'Soft Pastels', swatches: ['#FDE2E4', '#E2ECE9', '#DFE7FD', '#F0EFEB'] },
];

const CONSERVATIVENESS_OPTIONS: Array<{ id: 'low' | 'moderate' | 'high'; labelKey: string; defaultLabel: string }> = [
  { id: 'low', labelKey: 'onboarding.modesty.low', defaultLabel: 'Open' },
  { id: 'moderate', labelKey: 'onboarding.modesty.moderate', defaultLabel: 'Balanced' },
  { id: 'high', labelKey: 'onboarding.modesty.high', defaultLabel: 'Modest' },
];

const OCCUPATION_OPTIONS = [
  { id: 'office_corporate', labelKey: 'onboarding.occupation.office', defaultLabel: 'Executive / Office' },
  { id: 'tech_creative', labelKey: 'onboarding.occupation.creative', defaultLabel: 'Tech / Creative' },
  { id: 'remote_flexible', labelKey: 'onboarding.occupation.remote', defaultLabel: 'Remote / Hybrid' },
  { id: 'events_ceremonial', labelKey: 'onboarding.occupation.events', defaultLabel: 'Formal Events' },
  { id: 'student', labelKey: 'onboarding.occupation.student', defaultLabel: 'Campus / Student' },
  { id: 'active_onthego', labelKey: 'onboarding.occupation.active', defaultLabel: 'Active / On-the-Go' },
];

const PROFESSION_OPTIONS = [
  { id: 'personal_stylist', labelKey: 'onboarding.pro.personalStylist', defaultLabel: 'Personal Stylist' },
  { id: 'tailor', labelKey: 'onboarding.pro.tailor', defaultLabel: 'Bespoke Tailor' },
  { id: 'fashion_designer', labelKey: 'onboarding.pro.designer', defaultLabel: 'Fashion Designer' },
  { id: 'boutique_owner', labelKey: 'onboarding.pro.boutique', defaultLabel: 'Boutique Owner' },
  { id: 'image_consultant', labelKey: 'onboarding.pro.consultant', defaultLabel: 'Image Consultant' },
];

const SKIN_TONE_PALETTE = [
  '#FDDBB4', '#F1C27D', '#E0AC69', '#C68642',
  '#8D5524', '#F2C398', '#D4956A', '#A96232',
  '#6D3B1F', '#ECC9A0',
];

const HAIR_LENGTH_OPTIONS: Array<'short' | 'medium' | 'long'> = ['short', 'medium', 'long'];
const HAIR_TYPE_OPTIONS: Array<'straight' | 'wavy' | 'curly' | 'coily'> = ['straight', 'wavy', 'curly', 'coily'];
const HAIR_COLOR_SWATCHES = [
  { name: 'Black', hex: '#181412', key: 'profile.hairColors.black' },
  { name: 'Dark Brown', hex: '#322218', key: 'profile.hairColors.dark_brown' },
  { name: 'Brunette', hex: '#523421', key: 'profile.hairColors.brown' },
  { name: 'Auburn', hex: '#7A3522', key: 'profile.hairColors.auburn' },
  { name: 'Blonde', hex: '#C8A56E', key: 'profile.hairColors.blonde' },
  { name: 'Red', hex: '#9E3324', key: 'profile.hairColors.red' },
  { name: 'Gray', hex: '#8F959B', key: 'profile.hairColors.gray' },
];
const HAIR_STYLE_PRESETS = {
  female: [
    { value: 'Karre', key: 'profile.hairFields.default_style_female', defaultLabel: 'Karre' },
    { value: 'Long Flowing', key: 'profile.hairStyles.long_flowing', defaultLabel: 'Long Flowing' },
    { value: 'Ponytail', key: 'profile.hairStyles.ponytail', defaultLabel: 'Ponytail' },
    { value: 'Updo', key: 'profile.hairStyles.updo', defaultLabel: 'Updo' },
    { value: 'Pixie', key: 'profile.hairStyles.pixie', defaultLabel: 'Pixie' },
  ],
  male: [
    { value: 'Short Fashionable', key: 'profile.hairFields.default_style_male', defaultLabel: 'Short Fashionable' },
    { value: 'Buzz Cut', key: 'profile.hairStyles.buzz_cut', defaultLabel: 'Buzz Cut' },
    { value: 'Fade', key: 'profile.hairStyles.fade', defaultLabel: 'Fade' },
    { value: 'Curly Top', key: 'profile.hairStyles.curly_top', defaultLabel: 'Curly Top' },
    { value: 'Long Surfer', key: 'profile.hairStyles.long_surfer', defaultLabel: 'Long Surfer' },
  ],
};

export default function OnboardingScreen() {
  const { t, i18n } = useTranslation();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors } = useTheme();
  const { isAuthenticated } = useAuthState();
  const userState = useUserStore();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const userCustomizedCapsuleRef = useRef(false);

  const isRtl = i18n.dir() === 'rtl';
  const fromSettings = Boolean(route?.params?.fromSettings);
  const isGate = route?.name === 'OnboardingGate';

  const [draft, setDraft] = useState<OnboardingDraft>(() => {
    const initial: OnboardingDraft = {
      ...DEFAULT_ONBOARDING_DRAFT,
      preferred_language: (i18n.language || 'en').split('-')[0].toLowerCase(),
    };
    initial.starter_item_ids = autoSelectStarterCapsule(initial);
    initial.predicted_sizes = computeFallbackPrediction({
      ...initial.measurements,
      sex: initial.sex,
    });
    return initial;
  });

  const [activeCategoryTab, setActiveCategoryTab] = useState('recommended');
  const [predictingFit, setPredictingFit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [weatherInfo, setWeatherInfo] = useState<{ tempC: number; condition: string; city: string | null }>({
    tempC: 22,
    condition: 'Clear & Mild',
    city: null,
  });

  const s = useMemo(() => makeStyles(colors), [colors]);

  // Hydrate persisted draft from AsyncStorage on mount
  useEffect(() => {
    let cancelled = false;
    getOnboardingDraft().then((saved) => {
      if (cancelled || !saved) return;
      setDraft({
        ...saved,
        predicted_sizes:
          saved.predicted_sizes ||
          computeFallbackPrediction({
            ...saved.measurements,
            sex: saved.sex,
          }),
        preferred_language: (i18n.language || saved.preferred_language || 'en').split('-')[0].toLowerCase(),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [i18n.language]);

  // Fetch live weather once for weather-smart capsule suggestions
  useEffect(() => {
    let cancelled = false;
    const getWeatherFn = (api as any).getWeather || (api as any).misc?.getWeather;
    if (typeof getWeatherFn !== 'function') return;
    getWeatherFn()
      .then((w: any) => {
        const rawTemp = w?.temp_c ?? w?.temperature_c;
        if (!cancelled && typeof rawTemp === 'number') {
          setWeatherInfo({
            tempC: Math.round(rawTemp),
            condition: w.condition || 'Clear',
            city: w.city || null,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced live AI fit prediction (updates fallback synchronously so avatar morphs immediately)
  useEffect(() => {
    const m = draft.measurements;
    const fallback = computeFallbackPrediction({
      height_cm: m.height_cm,
      weight_kg: m.weight_kg,
      waist_cm: m.waist_cm,
      foot_length_cm: m.foot_length_cm,
      sex: draft.sex,
    });
    setDraft((prev) => ({ ...prev, predicted_sizes: fallback }));
    const timer = setTimeout(async () => {
      const predictFn = (api as any).predictMeasurements || (api as any).misc?.predictMeasurements;
      if (typeof predictFn !== 'function') {
        setDraft((prev) => ({ ...prev, predicted_sizes: fallback }));
        return;
      }
      setPredictingFit(true);
      try {
        const res = await predictFn({
          height: Number(m.height_cm) || 168,
          weight: Number(m.weight_kg) || 62,
          waist: Number(m.waist_cm) || 72,
          foot_length: Number(m.foot_length_cm) || 24.5,
          gender: draft.sex === 'male' ? 'male' : 'female',
        });
        if (res && (res.shoulders || res.recommended_sizes)) {
          setDraft((prev) => ({
            ...prev,
            predicted_sizes: {
              ...fallback,
              ...res,
              recommended_sizes: {
                ...fallback.recommended_sizes,
                ...(res.recommended_sizes || {}),
              },
            },
          }));
        } else {
          setDraft((prev) => ({ ...prev, predicted_sizes: fallback }));
        }
      } catch {
        setDraft((prev) => ({ ...prev, predicted_sizes: fallback }));
      } finally {
        setPredictingFit(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [
    draft.measurements.height_cm,
    draft.measurements.weight_kg,
    draft.measurements.waist_cm,
    draft.measurements.foot_length_cm,
    draft.sex,
  ]);

  const updateDraft = (patch: OnboardingDraftPatch) => {
    setDraft((prev) => {
      const optimistic: OnboardingDraft = {
        ...prev,
        ...patch,
        measurements: { ...prev.measurements, ...(patch.measurements || {}) },
        hair: { ...prev.hair, ...(patch.hair || {}) },
        professional: {
          ...prev.professional,
          ...(patch.professional || {}),
          business: {
            ...prev.professional.business,
            ...(patch.professional?.business || {}),
          },
        },
      };
      saveOnboardingDraft(patch, prev).catch(() => {});
      return optimistic;
    });
  };

  const step = Math.min(4, Math.max(1, draft.step || 1));
  const progressPct = PROGRESS_BY_STEP[step] || 20;
  const isImperial = draft.unit_system === 'imperial';

  const goToStep = (nextStep: number) => {
    const clamped = Math.min(4, Math.max(1, nextStep));
    updateDraft({ step: clamped });
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const handleSexChange = (newSex: 'female' | 'male') => {
    const nextAutoIds = autoSelectStarterCapsule({
      sex: newSex,
      aesthetics: draft.aesthetics,
      conservativeness: draft.conservativeness,
      occupation: draft.occupation,
      weather: { temp_c: weatherInfo.tempC },
    });
    const nextMeas =
      newSex === 'male'
        ? { height_cm: 178, weight_kg: 76, waist_cm: 84, foot_length_cm: 27, skin_tone: draft.measurements.skin_tone }
        : { height_cm: 166, weight_kg: 60, waist_cm: 70, foot_length_cm: 24, skin_tone: draft.measurements.skin_tone };
    const nextHair =
      newSex === 'male'
        ? { length: 'short' as const, type: draft.hair.type || 'straight', color: draft.hair.color || 'Dark Brown', style: 'Short Fashionable' }
        : { length: 'medium' as const, type: draft.hair.type || 'straight', color: draft.hair.color || 'Brunette', style: 'Karre' };
    setActiveCategoryTab('recommended');
    updateDraft({
      sex: newSex,
      measurements: nextMeas,
      hair: nextHair,
      starter_item_ids: nextAutoIds,
      aesthetics: newSex === 'male' ? draft.aesthetics.filter((a) => a !== 'dresses_skirts') : draft.aesthetics,
    });
  };

  const toggleAesthetic = (id: string) => {
    const cur = draft.aesthetics || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    const nextAuto = userCustomizedCapsuleRef.current
      ? draft.starter_item_ids
      : autoSelectStarterCapsule({
          sex: draft.sex,
          aesthetics: next,
          conservativeness: draft.conservativeness,
          occupation: draft.occupation,
          weather: { temp_c: weatherInfo.tempC },
        });
    updateDraft({ aesthetics: next, starter_item_ids: nextAuto });
  };

  const togglePalette = (id: string) => {
    const cur = draft.color_palette || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    updateDraft({ color_palette: next });
  };

  const toggleStarterItem = (id: string) => {
    userCustomizedCapsuleRef.current = true;
    const cur = draft.starter_item_ids || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    updateDraft({ starter_item_ids: next });
  };

  const handleAutoSelect = () => {
    userCustomizedCapsuleRef.current = false;
    const autoIds = autoSelectStarterCapsule({
      sex: draft.sex,
      aesthetics: draft.aesthetics,
      conservativeness: draft.conservativeness,
      occupation: draft.occupation,
      weather: { temp_c: weatherInfo.tempC },
    });
    updateDraft({ starter_item_ids: autoIds });
  };

  const rankedCapsuleItems = useMemo(
    () =>
      getStarterCapsuleForUser({
        sex: draft.sex,
        aesthetics: draft.aesthetics,
        conservativeness: draft.conservativeness,
        occupation: draft.occupation,
      }),
    [draft.sex, draft.aesthetics, draft.conservativeness, draft.occupation],
  );

  const visibleCapsuleItems = useMemo(() => {
    if (activeCategoryTab === 'recommended') return rankedCapsuleItems;
    return rankedCapsuleItems.filter((item) => item.silhouette_group === activeCategoryTab);
  }, [rankedCapsuleItems, activeCategoryTab]);

  const selectionValidation = useMemo(
    () => validateStarterSelection(draft.starter_item_ids),
    [draft.starter_item_ids],
  );

  const assembledOutfit = useMemo(
    () => assembleStarterOutfit(draft.starter_item_ids),
    [draft.starter_item_ids],
  );

  const pred =
    draft.predicted_sizes ||
    computeFallbackPrediction({
      height_cm: draft.measurements.height_cm,
      waist_cm: draft.measurements.waist_cm,
      foot_length_cm: draft.measurements.foot_length_cm,
      sex: draft.sex,
    });

  const formatLength = (cmVal: number) => {
    if (!isImperial) return `${Math.round(cmVal * 10) / 10} ${t('onboarding.units.cm', { defaultValue: 'cm' })}`;
    return `${Math.round((cmVal / 2.54) * 10) / 10} ${t('onboarding.units.in', { defaultValue: 'in' })}`;
  };

  const formatWeight = (kgVal: number) => {
    if (!isImperial) return `${Math.round(kgVal * 10) / 10} ${t('onboarding.units.kg', { defaultValue: 'kg' })}`;
    return `${Math.round(kgVal * 2.20462 * 10) / 10} ${t('onboarding.units.lb', { defaultValue: 'lb' })}`;
  };

  const categoryTabs = useMemo(() => {
    const isFemale = draft.sex !== 'male';
    return [
      { id: 'recommended', label: t('onboarding.step3.tabs.recommended', { defaultValue: 'Recommended' }), count: rankedCapsuleItems.length },
      { id: 'full_body', label: isFemale ? t('onboarding.step3.tabs.womenFullBody', { defaultValue: 'Dresses & Abayas' }) : t('onboarding.step3.tabs.menFullBody', { defaultValue: 'Suits & Thobes' }), count: rankedCapsuleItems.filter((i) => i.silhouette_group === 'full_body').length },
      ...(isFemale ? [{ id: 'skirts', label: t('onboarding.step3.tabs.skirts', { defaultValue: 'Skirts' }), count: rankedCapsuleItems.filter((i) => i.silhouette_group === 'skirts').length }] : []),
      { id: 'trousers', label: t('onboarding.step3.tabs.trousers', { defaultValue: 'Trousers & Jeans' }), count: rankedCapsuleItems.filter((i) => i.silhouette_group === 'trousers').length },
      { id: 'tops', label: isFemale ? t('onboarding.step3.tabs.womenTops', { defaultValue: 'Tops & Blouses' }) : t('onboarding.step3.tabs.menTops', { defaultValue: 'Shirts & Polos' }), count: rankedCapsuleItems.filter((i) => i.silhouette_group === 'tops').length },
      { id: 'outerwear', label: t('onboarding.step3.tabs.womenOuterwear', { defaultValue: 'Outerwear' }), count: rankedCapsuleItems.filter((i) => i.silhouette_group === 'outerwear').length },
      { id: 'footwear', label: t('onboarding.step3.tabs.footwear', { defaultValue: 'Footwear' }), count: rankedCapsuleItems.filter((i) => i.silhouette_group === 'footwear').length },
    ];
  }, [draft.sex, rankedCapsuleItems, t]);

  const handleGoogleSignInAndFinish = async () => {
    if (oauthBusy) return;
    setOauthBusy(true);
    try {
      await saveOnboardingDraft(draft, draft);
      const storedRef = await AsyncStorage.getItem('dressapp_ref_id').catch(() => null);
      const data = await api.googleLoginStart({
        mobile: true,
        returnUrl: OAUTH_RETURN_URL,
        ref: storedRef || '',
      });
      if (!data?.authorization_url) {
        throw new Error('No authorization URL returned from server.');
      }
      const result = await WebBrowser.openAuthSessionAsync(
        data.authorization_url,
        OAUTH_RETURN_URL,
        { preferEphemeralSession: true },
      );
      if (result.type === 'success' && result.url) {
        if (isAuthUrlConsumed(result.url)) return;
        markAuthUrlConsumed(result.url);

        let token: string | null = null;
        let errCode: string | null = null;
        if (result.url.includes('#')) {
          const params = new URLSearchParams(result.url.split('#')[1] ?? '');
          token = params.get('token');
          errCode = params.get('error');
        }
        if (!token && result.url.includes('?')) {
          const params = new URLSearchParams(result.url.split('?')[1]?.split('#')[0] ?? '');
          token = params.get('token');
          errCode = params.get('error');
        }
        if (!token) {
          const m = result.url.match(/[?&#]token=([^&#]+)/);
          if (m) token = decodeURIComponent(m[1]);
        }
        if (errCode) throw new Error(errCode);
        if (!token) throw new Error('No token received from sign-in.');

        resetAllStores();
        await tokenStore.set(token);
        // RootNavigator auto-flushes the persisted Step 4 draft on the guest -> signed-in transition.
        emitAuthChange(true);
      }
    } catch (err: any) {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        err?.response?.data?.detail || err?.message || t('auth.signInError', { defaultValue: 'Sign-in failed. Please try again.' }),
      );
    } finally {
      setOauthBusy(false);
    }
  };

  const handleAuthenticatedFinish = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { updatedUser, seededCount } = await flushOnboardingDraftToBackend({
        api,
        closetStore,
        currentUser: userState.user,
        draft,
        t,
      });
      if (updatedUser) userStore.setUser(updatedUser);
      await userStore.prewarm?.({ force: true }).catch(() => {});
      await closetStore.prewarm?.({ force: true }).catch(() => {});
      Alert.alert(
        t('common.success', { defaultValue: 'All set!' }),
        seededCount > 0
          ? t('onboarding.step4.savedSuccess', {
              defaultValue: 'Your Style DNA, AI Size Passport, and Starter Capsule are ready!',
            })
          : t('onboarding.step4.savedSuccess', {
              defaultValue: 'Your Style DNA and AI Size Passport have been updated!',
            }),
      );
      if (isGate) {
        emitOnboardingComplete();
      } else if (fromSettings && navigation.canGoBack()) {
        navigation.goBack();
      } else {
        navigation.navigate('MeTab' as any, { screen: 'Home' });
      }
    } catch (err: any) {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        err?.message ||
          t('onboarding.step4.saveError', {
            defaultValue: 'Could not save your onboarding profile. Please try again.',
          }),
      );
    } finally {
      setSaving(false);
    }
  };

  const BackChevron = isRtl ? Lucide.ChevronRight : Lucide.ChevronLeft;
  const NextChevron = isRtl ? Lucide.ChevronLeft : Lucide.ChevronRight;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      {/* ── Top Header + Endowed Progress Bar ───────────────────────── */}
      <View style={s.header}>
        <View style={s.headerTop}>
          <Text style={s.brandName} accessibilityRole="header">
            DressApp
          </Text>
          <View style={s.headerActions}>
            {!isAuthenticated ? (
              <TouchableOpacity
                onPress={async () => {
                  await clearOnboardingDraft();
                  navigation.navigate('Login');
                }}
                accessibilityRole="button"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={s.signInLink}>
                  {t('auth.signInLink', { defaultValue: 'Sign in' })}
                </Text>
              </TouchableOpacity>
            ) : !isGate ? (
              <TouchableOpacity
                onPress={() => (navigation.canGoBack() ? navigation.goBack() : null)}
                style={s.closeBtn}
                accessibilityRole="button"
                accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
              >
                <Lucide.X size={20} color={colors.foreground} />
              </TouchableOpacity>
            ) : null}
            <LanguagePicker testIdSuffix="onboarding" />
          </View>
        </View>

        <View style={s.progressMeta}>
          <Text style={s.stepCounter}>
            {t('onboarding.progress.stepCounter', {
              step,
              total: 4,
              defaultValue: `Step ${step} of 4`,
            })}
          </Text>
          <Text style={s.progressPct}>
            {t('onboarding.progress.percentComplete', {
              pct: progressPct,
              defaultValue: `${progressPct}% Complete`,
            })}
          </Text>
        </View>
        <View style={s.progressTrack}>
          <View style={[s.progressFill, { width: `${progressPct}%` }]} />
        </View>
      </View>

      {/* ── Scrollable Step Body ────────────────────────────────────── */}
      <ScrollView
        ref={scrollRef}
        style={s.body}
        contentContainerStyle={s.bodyContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* ══ STEP 1: STYLE, SILHOUETTE & LIFESTYLE DNA (20%) ════════ */}
        {step === 1 && (
          <View style={s.card}>
            <View style={s.badge}>
              <Lucide.Sparkles size={13} color={colors.primary} />
              <Text style={s.badgeText}>
                {t('onboarding.step1.badge', { defaultValue: '60-Second Personal Stylist Setup' })}
              </Text>
            </View>
            <Text style={s.title}>
              {t('onboarding.step1.title', { defaultValue: 'Tell us about your style' })}
            </Text>
            <Text style={s.subtitle}>
              {t('onboarding.step1.subtitle', {
                defaultValue:
                  'Select your preferred cuts, modesty level, and daily routine so we can calibrate your avatar and starter wardrobe.',
              })}
            </Text>

            {/* 1. Department / Sex */}
            <Text style={s.sectionLabel}>
              {t('onboarding.step1.departmentLabel', { defaultValue: '1. PRIMARY WARDROBE & AVATAR' })}
            </Text>
            <View style={s.row2}>
              {[
                {
                  id: 'female' as const,
                  title: t('onboarding.step1.womenCollection', { defaultValue: "Women's Wardrobe" }),
                  desc: t('onboarding.step1.womenDesc', { defaultValue: 'Dresses, skirts, abayas, suits & blouses' }),
                },
                {
                  id: 'male' as const,
                  title: t('onboarding.step1.menCollection', { defaultValue: "Men's Wardrobe" }),
                  desc: t('onboarding.step1.menDesc', { defaultValue: 'Suits, trousers, thobes, kurtas & shirts' }),
                },
              ].map((opt) => {
                const active = draft.sex === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => handleSexChange(opt.id)}
                    style={[s.deptCard, active && s.deptCardActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <View style={s.deptHeader}>
                      <Text style={s.deptTitle}>{opt.title}</Text>
                      {active && <Lucide.Check size={16} color={colors.primary} />}
                    </View>
                    <Text style={s.deptDesc} numberOfLines={2}>
                      {opt.desc}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 2. Aesthetics */}
            <Text style={s.sectionLabel}>
              {t('onboarding.step1.aestheticsLabel', { defaultValue: '2. PREFERRED SILHOUETTES & AESTHETICS' })}
            </Text>
            <View style={s.chipWrap}>
              {AESTHETIC_OPTIONS.filter((opt) => (draft.sex === 'male' ? opt.id !== 'dresses_skirts' : true)).map((opt) => {
                const active = (draft.aesthetics || []).includes(opt.id);
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => toggleAesthetic(opt.id)}
                    style={[s.chip, active && s.chipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    {active && <Lucide.Check size={13} color="#FFFFFF" />}
                    <Text style={[s.chipText, active && s.chipTextActive]}>
                      {t(opt.labelKey, { defaultValue: opt.defaultLabel })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 3. Color Palette */}
            <Text style={s.sectionLabel}>
              {t('onboarding.step1.paletteLabel', { defaultValue: '3. FAVORITE COLOR PALETTES' })}
            </Text>
            <View style={s.paletteList}>
              {PALETTE_OPTIONS.map((pal) => {
                const active = (draft.color_palette || []).includes(pal.id);
                return (
                  <TouchableOpacity
                    key={pal.id}
                    onPress={() => togglePalette(pal.id)}
                    style={[s.paletteCard, active && s.paletteCardActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <View style={s.swatchRow}>
                      {pal.swatches.map((hex) => (
                        <View key={hex} style={[s.swatchDot, { backgroundColor: hex }]} />
                      ))}
                    </View>
                    <Text style={s.paletteLabel}>
                      {t(pal.labelKey, { defaultValue: pal.defaultLabel })}
                    </Text>
                    {active && <Lucide.Check size={16} color={colors.primary} />}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 4. Modesty */}
            <Text style={s.sectionLabel}>
              {t('onboarding.step1.modestyLabel', { defaultValue: '4. COVERAGE & MODESTY' })}
            </Text>
            <View style={s.row3}>
              {CONSERVATIVENESS_OPTIONS.map((opt) => {
                const active = draft.conservativeness === opt.id;
                return (
                  <TouchableOpacity
                    key={opt.id}
                    onPress={() => {
                      const nextAuto = userCustomizedCapsuleRef.current
                        ? draft.starter_item_ids
                        : autoSelectStarterCapsule({
                            sex: draft.sex,
                            aesthetics: draft.aesthetics,
                            conservativeness: opt.id,
                            occupation: draft.occupation,
                            weather: { temp_c: weatherInfo.tempC },
                          });
                      updateDraft({ conservativeness: opt.id, starter_item_ids: nextAuto });
                    }}
                    style={[s.segBtn, active && s.segBtnActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[s.segText, active && s.segTextActive]}>
                      {t(opt.labelKey, { defaultValue: opt.defaultLabel })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 5. Daily Routine */}
            <Text style={s.sectionLabel}>
              {t('onboarding.step1.occupationLabel', { defaultValue: '5. DAILY ROUTINE / SETTING' })}
            </Text>
            <View style={s.chipWrap}>
              {OCCUPATION_OPTIONS.map((occ) => {
                const active = draft.occupation === occ.id;
                return (
                  <TouchableOpacity
                    key={occ.id}
                    onPress={() => updateDraft({ occupation: occ.id })}
                    style={[s.chip, active && s.chipDarkActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[s.chipText, active && s.chipTextActive]}>
                      {t(occ.labelKey, { defaultValue: occ.defaultLabel })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* 6. Fashion Professional Toggle */}
            <View style={s.proCard}>
              <View style={s.proHeaderRow}>
                <View style={s.proIconWrap}>
                  <Lucide.Briefcase size={16} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.proTitle}>
                    {t('onboarding.step1.proToggleTitle', {
                      defaultValue: 'Are you a Stylist, Tailor, or Designer?',
                    })}
                  </Text>
                  <Text style={s.proSub}>
                    {t('onboarding.step1.proToggleSubtitle', {
                      defaultValue: 'Get listed in the DressApp Experts Registry.',
                    })}
                  </Text>
                </View>
                <Switch
                  value={Boolean(draft.is_professional)}
                  onValueChange={(val) =>
                    updateDraft({
                      is_professional: val,
                      professional: { ...draft.professional, is_professional: val },
                    })
                  }
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>
              {draft.is_professional && (
                <View style={s.proForm}>
                  <View style={s.chipWrap}>
                    {PROFESSION_OPTIONS.map((prof) => {
                      const active = draft.professional.profession === prof.id;
                      return (
                        <TouchableOpacity
                          key={prof.id}
                          onPress={() =>
                            updateDraft({
                              professional: { ...draft.professional, profession: prof.id },
                            })
                          }
                          style={[s.chip, active && s.chipActive]}
                        >
                          <Text style={[s.chipText, active && s.chipTextActive]}>
                            {t(prof.labelKey, { defaultValue: prof.defaultLabel })}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <TextInput
                    style={s.input}
                    placeholder={t('onboarding.step1.proBusinessName', { defaultValue: 'Business or Studio Name' })}
                    placeholderTextColor={colors.mutedFg}
                    value={draft.professional.business.name}
                    onChangeText={(name) =>
                      updateDraft({
                        professional: {
                          ...draft.professional,
                          business: { ...draft.professional.business, name },
                        },
                      })
                    }
                  />
                  <TextInput
                    style={s.input}
                    placeholder={t('onboarding.step1.proCity', { defaultValue: 'City & Country' })}
                    placeholderTextColor={colors.mutedFg}
                    value={draft.professional.business.address}
                    onChangeText={(address) =>
                      updateDraft({
                        professional: {
                          ...draft.professional,
                          business: { ...draft.professional.business, address },
                        },
                      })
                    }
                  />
                </View>
              )}
            </View>
          </View>
        )}

        {/* ══ STEP 2: AI FIT & AVATAR CALIBRATION (50%) ══════════════ */}
        {step === 2 && (
          <View style={s.card}>
            <View style={s.rowBetween}>
              <View style={s.badge}>
                <Lucide.Ruler size={13} color={colors.primary} />
                <Text style={s.badgeText}>
                  {t('onboarding.step2.badge', { defaultValue: 'AI Fit & Avatar' })}
                </Text>
              </View>
              <View style={s.unitToggle}>
                {(['metric', 'imperial'] as const).map((u) => {
                  const active = draft.unit_system === u;
                  return (
                    <TouchableOpacity
                      key={u}
                      onPress={() => updateDraft({ unit_system: u })}
                      style={[s.unitBtn, active && s.unitBtnActive]}
                    >
                      <Text style={[s.unitText, active && s.unitTextActive]}>
                        {u === 'metric'
                          ? t('onboarding.step2.unitMetric', { defaultValue: 'cm/kg' })
                          : t('onboarding.step2.unitImperial', { defaultValue: 'in/lb' })}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <Text style={s.title}>
              {t('onboarding.step2.title', { defaultValue: 'Calibrate your avatar & size passport' })}
            </Text>
            <Text style={s.subtitle}>
              {t('onboarding.step2.subtitle', {
                defaultValue: 'Slide 4 quick measurements for instant size predictions.',
              })}
            </Text>

            {/* Live Morphing Avatar Stage (reflects sliders, skin tone & hair in real time) */}
            <View style={s.avatarStage}>
              <View style={s.fittedStageWrap}>
                <FittedAvatarStage
                  height={330}
                  bgColor="#F8F6F1"
                  interactive={true}
                  outfitItems={{}}
                  measurements={{
                    height: draft.measurements.height_cm,
                    weight: draft.measurements.weight_kg,
                    waist: draft.measurements.waist_cm,
                    foot_length: draft.measurements.foot_length_cm,
                    shoulders: pred.shoulders,
                    chest: pred.chest,
                    hip: pred.hip,
                    arm_length: pred.sleeve,
                    inseam: pred.inseam,
                    outseam: pred.outseam,
                  }}
                  sex={draft.sex}
                  skinColor={draft.measurements.skin_tone}
                  hair={draft.hair}
                />
              </View>
            </View>

            {/* 4 Sliders */}
            <View style={s.sliderGroup}>
              <View style={s.sliderHeader}>
                <Text style={s.sliderLabel}>{t('onboarding.step2.height', { defaultValue: 'Height' })}</Text>
                <Text style={s.sliderVal}>{formatLength(draft.measurements.height_cm)}</Text>
              </View>
              <Slider
                minimumValue={140}
                maximumValue={210}
                step={1}
                value={draft.measurements.height_cm}
                onValueChange={(v) => updateDraft({ measurements: { height_cm: v } })}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.border}
                thumbTintColor={colors.primary}
              />

              <View style={s.sliderHeader}>
                <Text style={s.sliderLabel}>{t('onboarding.step2.weight', { defaultValue: 'Weight' })}</Text>
                <Text style={s.sliderVal}>{formatWeight(draft.measurements.weight_kg)}</Text>
              </View>
              <Slider
                minimumValue={40}
                maximumValue={140}
                step={1}
                value={draft.measurements.weight_kg}
                onValueChange={(v) => updateDraft({ measurements: { weight_kg: v } })}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.border}
                thumbTintColor={colors.primary}
              />

              <View style={s.sliderHeader}>
                <Text style={s.sliderLabel}>{t('onboarding.step2.waist', { defaultValue: 'Waist Circumference' })}</Text>
                <Text style={s.sliderVal}>{formatLength(draft.measurements.waist_cm)}</Text>
              </View>
              <Slider
                minimumValue={55}
                maximumValue={130}
                step={1}
                value={draft.measurements.waist_cm}
                onValueChange={(v) => updateDraft({ measurements: { waist_cm: v } })}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.border}
                thumbTintColor={colors.primary}
              />

              <View style={s.sliderHeader}>
                <Text style={s.sliderLabel}>{t('onboarding.step2.footLength', { defaultValue: 'Foot Length' })}</Text>
                <Text style={s.sliderVal}>{formatLength(draft.measurements.foot_length_cm)}</Text>
              </View>
              <Slider
                minimumValue={20}
                maximumValue={32}
                step={0.5}
                value={draft.measurements.foot_length_cm}
                onValueChange={(v) => updateDraft({ measurements: { foot_length_cm: v } })}
                minimumTrackTintColor={colors.primary}
                maximumTrackTintColor={colors.border}
                thumbTintColor={colors.primary}
              />
            </View>

            {/* Skin Tone Swatches */}
            <Text style={s.sectionLabel}>
              {t('onboarding.step2.skinTone', { defaultValue: 'AVATAR SKIN TONE' })}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.toneRow}>
              {SKIN_TONE_PALETTE.map((hex) => {
                const active = draft.measurements.skin_tone.toLowerCase() === hex.toLowerCase();
                return (
                  <TouchableOpacity
                    key={hex}
                    onPress={() => updateDraft({ measurements: { skin_tone: hex } })}
                    style={[s.toneDot, { backgroundColor: hex }, active && s.toneDotActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  />
                );
              })}
            </ScrollView>

            {/* Hair Settings */}
            <View style={s.hairCard}>
              <Text style={s.sectionLabel}>
                {t('profile.sections.hair', { defaultValue: 'HAIR' })}
              </Text>

              <Text style={s.hairSubLabel}>
                {t('profile.hairFields.length', { defaultValue: 'Hair Length' })}
              </Text>
              <View style={s.row3}>
                {HAIR_LENGTH_OPTIONS.map((len) => {
                  const active = draft.hair.length === len;
                  return (
                    <TouchableOpacity
                      key={len}
                      onPress={() => updateDraft({ hair: { length: len } })}
                      style={[s.segBtn, active && s.segBtnActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[s.segText, active && s.segTextActive]}>
                        {t(`profile.hairFields.length_${len}`, { defaultValue: len.charAt(0).toUpperCase() + len.slice(1) })}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={s.hairSubLabel}>
                {t('profile.hairFields.type', { defaultValue: 'Hair Type' })}
              </Text>
              <View style={s.chipWrap}>
                {HAIR_TYPE_OPTIONS.map((ht) => {
                  const active = draft.hair.type === ht;
                  return (
                    <TouchableOpacity
                      key={ht}
                      onPress={() => updateDraft({ hair: { type: ht } })}
                      style={[s.chip, active && s.chipActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[s.chipText, active && s.chipTextActive]}>
                        {t(`profile.hairFields.type_${ht}`, { defaultValue: ht.charAt(0).toUpperCase() + ht.slice(1) })}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={s.hairSubLabel}>
                {t('profile.hairFields.color', { defaultValue: 'Hair Color' })}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.toneRow}>
                {HAIR_COLOR_SWATCHES.map((sw) => {
                  const active = String(draft.hair.color || '').toLowerCase() === sw.name.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={sw.name}
                      onPress={() => updateDraft({ hair: { color: sw.name } })}
                      style={[s.toneDot, { backgroundColor: sw.hex }, active && s.toneDotActive]}
                      accessibilityRole="button"
                      accessibilityLabel={t(sw.key, { defaultValue: sw.name })}
                      accessibilityState={{ selected: active }}
                    />
                  );
                })}
              </ScrollView>

              <Text style={s.hairSubLabel}>
                {t('profile.hairFields.style', { defaultValue: 'Hair Style' })}
              </Text>
              <View style={s.chipWrap}>
                {(HAIR_STYLE_PRESETS[draft.sex === 'male' ? 'male' : 'female'] || []).map((st) => {
                  const active = String(draft.hair.style || '').toLowerCase() === st.value.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={st.value}
                      onPress={() => updateDraft({ hair: { style: st.value } })}
                      style={[s.chip, active && s.chipDarkActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[s.chipText, active && s.chipTextActive]}>
                        {t(st.key, { defaultValue: st.defaultLabel })}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Live AI Size Passport */}
            <View style={s.passportCard}>
              <View style={s.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Lucide.Sparkles size={14} color={colors.primary} />
                  <Text style={s.passportTitle}>
                    {t('onboarding.step2.sizePassportTitle', { defaultValue: 'AI Size Passport' })}
                  </Text>
                </View>
                {predictingFit && <ActivityIndicator size="small" color={colors.primary} />}
              </View>
              <View style={s.passportGrid}>
                {[
                  { label: t('onboarding.step2.shoulders', { defaultValue: 'Shoulders' }), val: formatLength(pred.shoulders) },
                  { label: t('onboarding.step2.chest', { defaultValue: 'Chest' }), val: formatLength(pred.chest) },
                  { label: t('onboarding.step2.hips', { defaultValue: 'Hips' }), val: formatLength(pred.hip) },
                  { label: t('onboarding.step2.inseam', { defaultValue: 'Inseam' }), val: formatLength(pred.inseam) },
                  { label: t('onboarding.step2.topSize', { defaultValue: 'Top Size' }), val: pred.recommended_sizes.shirt_size },
                  { label: t('onboarding.step2.shoeSize', { defaultValue: 'US Shoe' }), val: String(pred.recommended_sizes.shoe_size_us) },
                ].map((cell) => (
                  <View key={cell.label} style={s.passportCell}>
                    <Text style={s.passportLabel}>{cell.label}</Text>
                    <Text style={s.passportVal}>{cell.val}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        )}

        {/* ══ STEP 3: STARTER CAPSULE PICKER (80%) ═══════════════════ */}
        {step === 3 && (
          <View style={s.card}>
            <View style={s.badge}>
              <Lucide.Shirt size={13} color={colors.primary} />
              <Text style={s.badgeText}>
                {t('onboarding.step3.badge', { defaultValue: 'Starter Capsule' })}
              </Text>
            </View>
            <Text style={s.title}>
              {t('onboarding.step3.title', { defaultValue: 'Pick at least 4 staples' })}
            </Text>
            <Text style={s.subtitle}>
              {t('onboarding.step3.subtitle', {
                defaultValue:
                  'Choose items like the ones you already own (Full-Body + Footwear, OR Top + Bottom + Footwear) to unlock your first look.',
              })}
            </Text>

            <TouchableOpacity onPress={handleAutoSelect} style={s.autoBtn} accessibilityRole="button">
              <Lucide.Wand2 size={15} color={colors.primary} />
              <Text style={s.autoBtnText}>
                {t('onboarding.step3.autoSelectBtn', { defaultValue: 'Auto-Select 4 Staples for My Style' })}
              </Text>
            </TouchableOpacity>

            {/* Readiness Banner */}
            <View style={[s.readinessBar, selectionValidation.isComplete && s.readinessBarComplete]}>
              <View style={[s.readinessBadge, selectionValidation.isComplete && s.readinessBadgeComplete]}>
                {selectionValidation.isComplete ? (
                  <Lucide.Check size={14} color="#FFFFFF" />
                ) : (
                  <Text style={s.readinessCount}>{selectionValidation.totalSelected}</Text>
                )}
              </View>
              <Text style={[s.readinessText, selectionValidation.isComplete && { color: '#064E3B' }]}>
                {selectionValidation.isComplete
                  ? t('onboarding.step3.readyMessage', {
                      count: selectionValidation.totalSelected,
                      defaultValue: `Complete outfit unlocked (${selectionValidation.totalSelected} staples selected)!`,
                    })
                  : t('onboarding.step3.incompleteMessage', {
                      count: selectionValidation.totalSelected,
                      defaultValue: `${selectionValidation.totalSelected}/4 selected — add a top/bottom or full-body piece plus footwear.`,
                    })}
              </Text>
            </View>

            {/* Category Tabs */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabRow}>
              {categoryTabs.map((tab) => {
                const active = activeCategoryTab === tab.id;
                return (
                  <TouchableOpacity
                    key={tab.id}
                    onPress={() => setActiveCategoryTab(tab.id)}
                    style={[s.tabChip, active && s.tabChipActive]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[s.tabChipText, active && s.tabChipTextActive]}>
                      {tab.label} ({tab.count})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {/* 2-Column Garment Grid */}
            <View style={s.capsuleGrid}>
              {visibleCapsuleItems.map((item) => {
                const isSelected = (draft.starter_item_ids || []).includes(item.id);
                const imgUri = resolveOnboardingImageUrl(item.image_url);
                return (
                  <TouchableOpacity
                    key={item.id}
                    onPress={() => toggleStarterItem(item.id)}
                    style={[s.itemCard, isSelected && s.itemCardSelected]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                  >
                    <View style={s.itemImgBox}>
                      <Image source={{ uri: imgUri }} style={s.itemImg} contentFit="contain" transition={120} />
                      <View style={[s.itemCheck, isSelected && s.itemCheckActive]}>
                        {isSelected && <Lucide.Check size={12} color="#FFFFFF" />}
                      </View>
                    </View>
                    <Text style={s.itemCat} numberOfLines={1}>
                      {labelForSubCategory(item.sub_category, t)}
                    </Text>
                    <Text style={s.itemTitle} numberOfLines={2}>
                      {t(`onboarding.items.${item.id}`, { defaultValue: item.title })}
                    </Text>
                    <Text style={s.itemMeta} numberOfLines={1}>
                      {labelForColor(item.color, t)} · {labelForMaterial(item.material, t)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Migration Notice */}
            <View style={s.migrationBanner}>
              <Lucide.ArrowRightLeft size={16} color="#B45309" />
              <Text style={s.migrationText}>
                {t('onboarding.step3.migrationProPrompt', {
                  defaultValue:
                    'Already have a closet in Whering, Acloset, Stylebook, or Indyx? Import it anytime from your Home screen after setup.',
                })}
              </Text>
            </View>
          </View>
        )}

        {/* ══ STEP 4: FIRST AI OUTFIT & FINISH (95%) ═════════════════ */}
        {step === 4 && (
          <View style={s.card}>
            <View style={s.badge}>
              <Lucide.Sparkles size={13} color={colors.primary} />
              <Text style={s.badgeText}>
                {t('onboarding.step4.badge', { defaultValue: 'Your First AI Look' })}
              </Text>
            </View>
            <Text style={s.title}>
              {t('onboarding.step4.title', { defaultValue: 'Your capsule is ready to wear' })}
            </Text>
            <Text style={s.subtitle}>
              {t('onboarding.step4.subtitle', {
                defaultValue: 'Here is your first coordinated look matched to your proportions and local weather.',
              })}
            </Text>

            <View style={s.weatherPill}>
              <Lucide.CloudSun size={15} color={colors.primary} />
              <Text style={s.weatherText}>
                {weatherInfo.tempC}°C · {weatherInfo.condition}
                {weatherInfo.city ? ` (${weatherInfo.city})` : ''}
              </Text>
            </View>

            <View style={s.avatarStage}>
              <View style={s.fittedStageWrap}>
                <FittedAvatarStage
                  height={370}
                  bgColor="#F8F6F1"
                  outfitItems={assembledOutfit.avatarOutfitItems}
                  measurements={{
                    height: draft.measurements.height_cm,
                    weight: draft.measurements.weight_kg,
                    waist: draft.measurements.waist_cm,
                    foot_length: draft.measurements.foot_length_cm,
                    shoulders: pred.shoulders,
                    chest: pred.chest,
                    hip: pred.hip,
                    arm_length: pred.sleeve,
                    inseam: pred.inseam,
                    outseam: pred.outseam,
                  }}
                  sex={draft.sex}
                  skinColor={draft.measurements.skin_tone}
                  hair={draft.hair}
                  interactive={true}
                />
              </View>
              <View style={s.harmonyPill}>
                <Lucide.Check size={13} color="#047857" />
                <Text style={s.harmonyText}>
                  {assembledOutfit.mode === 'full_body'
                    ? t('onboarding.step4.fullBodyHarmony', { defaultValue: 'Full-Body Silhouette Fitted' })
                    : t('onboarding.step4.separatesHarmony', { defaultValue: 'Tailored Separates Fitted' })}
                </Text>
              </View>
            </View>

            <Text style={s.sectionLabel}>
              {t('onboarding.step4.outfitPiecesTitle', { defaultValue: 'ASSEMBLED HEAD-TO-TOE LOOK' })}
            </Text>
            <View style={s.piecesStrip}>
              {assembledOutfit.pieces.map((piece) => (
                <View key={piece.id} style={s.pieceMini}>
                  <Image
                    source={{ uri: resolveOnboardingImageUrl(piece.image_url) }}
                    style={s.pieceMiniImg}
                    contentFit="contain"
                  />
                  <Text style={s.pieceMiniText} numberOfLines={2}>
                    {t(`onboarding.items.${piece.id}`, { defaultValue: piece.title })}
                  </Text>
                </View>
              ))}
            </View>

            {/* Primary Finish CTA */}
            {!isAuthenticated ? (
              <TouchableOpacity
                onPress={handleGoogleSignInAndFinish}
                disabled={oauthBusy}
                style={[s.primaryCta, oauthBusy && { opacity: 0.7 }]}
                accessibilityRole="button"
              >
                {oauthBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={s.primaryCtaText}>
                    {t('auth.continueWithGoogle', { defaultValue: 'Continue with Google' })}
                  </Text>
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={handleAuthenticatedFinish}
                disabled={saving}
                style={[s.primaryCta, saving && { opacity: 0.7 }]}
                accessibilityRole="button"
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Lucide.CheckCircle2 size={18} color="#FFFFFF" />
                    <Text style={s.primaryCtaText}>
                      {t('onboarding.step4.enterClosetBtn', { defaultValue: 'Save & Go to Home' })}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        )}
      </ScrollView>

      {/* ── Sticky Bottom Navigation Bar ────────────────────────────── */}
      <View style={s.footer}>
        {step > 1 ? (
          <TouchableOpacity
            onPress={() => goToStep(step - 1)}
            style={s.backBtn}
            accessibilityRole="button"
          >
            <BackChevron size={18} color={colors.foreground} />
            <Text style={s.backBtnText}>{t('common.back', { defaultValue: 'Back' })}</Text>
          </TouchableOpacity>
        ) : (
          <View />
        )}

        {step < 4 && (
          <TouchableOpacity
            onPress={() => goToStep(step + 1)}
            disabled={step === 3 && !selectionValidation.isComplete}
            style={[
              s.nextBtn,
              step === 3 && !selectionValidation.isComplete && s.nextBtnDisabled,
            ]}
            accessibilityRole="button"
          >
            <Text style={s.nextBtnText}>
              {step === 3
                ? t('onboarding.step3.revealLookBtn', { defaultValue: 'See My First Look' })
                : t('common.continue', { defaultValue: 'Continue' })}
            </Text>
            <NextChevron size={18} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#F6F3EC' },
    header: {
      backgroundColor: '#FFFFFF',
      paddingHorizontal: spacing[4],
      paddingTop: spacing[2],
      paddingBottom: spacing[3],
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing[2],
    },
    brandName: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.xl,
      color: colors.primary,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    signInLink: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.xs,
      color: colors.foreground,
      textDecorationLine: 'underline',
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.secondary,
    },
    progressMeta: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 6,
    },
    stepCounter: {
      fontFamily: fonts.bodySemiBold,
      fontSize: fontSizes.xs,
      color: colors.foreground,
    },
    progressPct: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs,
      color: colors.primary,
    },
    progressTrack: {
      height: 8,
      borderRadius: 99,
      backgroundColor: '#EFECE5',
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      borderRadius: 99,
      backgroundColor: colors.primary,
    },
    body: { flex: 1 },
    bodyContent: {
      padding: spacing[4],
      paddingBottom: spacing[8],
    },
    card: {
      backgroundColor: '#FFFFFF',
      borderRadius: radii.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing[4],
      gap: spacing[3],
      ...shadows.sm,
    },
    badge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: '#F2EFE7',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 99,
    },
    badgeText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 11,
      color: colors.primary,
    },
    title: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes['2xl'],
      color: colors.foreground,
      lineHeight: 28,
    },
    subtitle: {
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      color: colors.mutedFg,
      lineHeight: 20,
    },
    sectionLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      letterSpacing: 0.6,
      color: colors.mutedFg,
      marginTop: spacing[2],
    },
    row2: { flexDirection: 'row', gap: 10 },
    row3: { flexDirection: 'row', gap: 8 },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    deptCard: {
      flex: 1,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#FFFFFF',
      padding: 12,
    },
    deptCardActive: {
      borderColor: colors.primary,
      backgroundColor: '#F4F8F5',
      borderWidth: 1.5,
    },
    deptHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    deptTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.sm,
      color: colors.foreground,
      flex: 1,
    },
    deptDesc: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.mutedFg,
      lineHeight: 15,
    },
    chipWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#FFFFFF',
    },
    chipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    chipDarkActive: {
      backgroundColor: '#1E2923',
      borderColor: '#1E2923',
    },
    chipText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 12,
      color: colors.foreground,
    },
    chipTextActive: {
      color: '#FFFFFF',
    },
    paletteList: { gap: 8 },
    paletteCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: '#FFFFFF',
    },
    paletteCardActive: {
      borderColor: colors.primary,
      backgroundColor: '#F4F8F5',
      borderWidth: 1.5,
    },
    swatchRow: { flexDirection: 'row', gap: 4 },
    swatchDot: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: 'rgba(0,0,0,0.12)',
    },
    paletteLabel: {
      flex: 1,
      fontFamily: fonts.bodySemiBold,
      fontSize: 13,
      color: colors.foreground,
    },
    segBtn: {
      flex: 1,
      paddingVertical: 10,
      paddingHorizontal: 8,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      backgroundColor: '#FFFFFF',
    },
    segBtnActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    segText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 12,
      color: colors.foreground,
    },
    segTextActive: { color: '#FFFFFF' },
    proCard: {
      marginTop: spacing[2],
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#FAF7F1',
      padding: 12,
      gap: 10,
    },
    proHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    proIconWrap: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: '#FFFFFF',
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    proTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: colors.foreground,
    },
    proSub: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.mutedFg,
    },
    proForm: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: 10,
      gap: 8,
    },
    input: {
      backgroundColor: '#FFFFFF',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radii.md,
      paddingHorizontal: 12,
      paddingVertical: Platform.OS === 'ios' ? 11 : 8,
      fontFamily: fonts.body,
      fontSize: 13,
      color: colors.foreground,
    },
    unitToggle: {
      flexDirection: 'row',
      backgroundColor: '#F2EFE7',
      borderRadius: 99,
      padding: 3,
    },
    unitBtn: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 99,
    },
    unitBtnActive: {
      backgroundColor: '#FFFFFF',
      ...shadows.sm,
    },
    unitText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.mutedFg,
    },
    unitTextActive: { color: colors.foreground },
    avatarStage: {
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: '#F8F6F1',
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 12,
      gap: 8,
      overflow: 'hidden',
    },
    fittedStageWrap: {
      width: '100%',
      height: 370,
      overflow: 'hidden',
    },
    sliderGroup: { gap: 4 },
    sliderHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 6,
    },
    sliderLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: colors.foreground,
    },
    sliderVal: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: colors.primary,
    },
    toneRow: {
      flexDirection: 'row',
      gap: 10,
      paddingVertical: 4,
    },
    toneDot: {
      width: 34,
      height: 34,
      borderRadius: 17,
      borderWidth: 2,
      borderColor: 'rgba(0,0,0,0.1)',
    },
    toneDotActive: {
      borderColor: colors.primary,
      borderWidth: 3,
    },
    hairCard: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingTop: spacing[2],
      marginTop: spacing[1],
      gap: 8,
    },
    hairSubLabel: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 11,
      color: colors.mutedFg,
      marginTop: 2,
    },
    passportCard: {
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#F8F6F1',
      padding: 12,
      gap: 10,
    },
    passportTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: colors.foreground,
    },
    passportGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    passportCell: {
      width: '30.5%',
      backgroundColor: '#FFFFFF',
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 8,
      paddingHorizontal: 6,
      alignItems: 'center',
    },
    passportLabel: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
    },
    passportVal: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: colors.foreground,
      marginTop: 2,
    },
    autoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.primary,
      backgroundColor: '#F4F8F5',
      paddingVertical: 10,
      paddingHorizontal: 14,
    },
    autoBtnText: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: colors.primary,
    },
    readinessBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#FAF7F1',
      padding: 10,
    },
    readinessBarComplete: {
      backgroundColor: '#ECFDF5',
      borderColor: '#6EE7B7',
    },
    readinessBadge: {
      width: 24,
      height: 24,
      borderRadius: 12,
      backgroundColor: '#FFFFFF',
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    readinessBadgeComplete: {
      backgroundColor: '#059669',
      borderColor: '#059669',
    },
    readinessCount: {
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.foreground,
    },
    readinessText: {
      flex: 1,
      fontFamily: fonts.bodySemiBold,
      fontSize: 12,
      color: colors.foreground,
    },
    tabRow: {
      flexDirection: 'row',
      gap: 8,
      paddingVertical: 2,
    },
    tabChip: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 99,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#FFFFFF',
    },
    tabChipActive: {
      backgroundColor: '#1E2923',
      borderColor: '#1E2923',
    },
    tabChipText: {
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.foreground,
    },
    tabChipTextActive: { color: '#FFFFFF' },
    capsuleGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    itemCard: {
      width: '48%',
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#FFFFFF',
      padding: 8,
    },
    itemCardSelected: {
      borderColor: colors.primary,
      borderWidth: 2,
      backgroundColor: '#F4F8F5',
    },
    itemImgBox: {
      width: '100%',
      aspectRatio: 1,
      borderRadius: radii.md,
      backgroundColor: '#F6F4EF',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 6,
      position: 'relative',
      overflow: 'hidden',
    },
    itemImg: { width: '90%', height: '90%' },
    itemCheck: {
      position: 'absolute',
      top: 6,
      end: 6,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: 'rgba(255,255,255,0.9)',
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    itemCheckActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    itemCat: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.primary,
      textTransform: 'uppercase',
    },
    itemTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.foreground,
      marginTop: 2,
      lineHeight: 16,
    },
    itemMeta: {
      fontFamily: fonts.body,
      fontSize: 10,
      color: colors.mutedFg,
      marginTop: 2,
    },
    migrationBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: '#FCD34D',
      backgroundColor: '#FFFBEB',
      padding: 10,
    },
    migrationText: {
      flex: 1,
      fontFamily: fonts.body,
      fontSize: 11,
      color: '#78350F',
      lineHeight: 16,
    },
    weatherPill: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: '#F2EFE7',
      borderRadius: 99,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    weatherText: {
      fontFamily: fonts.bodyBold,
      fontSize: 12,
      color: colors.foreground,
    },
    harmonyPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: '#D1FAE5',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 99,
    },
    harmonyText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: '#065F46',
    },
    piecesStrip: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    pieceMini: {
      width: '23%',
      minWidth: 72,
      backgroundColor: '#F8F6F1',
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 6,
      alignItems: 'center',
    },
    pieceMiniImg: {
      width: 52,
      height: 52,
    },
    pieceMiniText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 10,
      color: colors.foreground,
      textAlign: 'center',
      marginTop: 4,
    },
    primaryCta: {
      marginTop: spacing[2],
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      borderRadius: radii.md,
      height: 50,
    },
    primaryCtaText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.base,
      color: '#FFFFFF',
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: '#FFFFFF',
      paddingHorizontal: spacing[4],
      paddingVertical: spacing[3],
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    backBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: '#FFFFFF',
    },
    backBtnText: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: colors.foreground,
    },
    nextBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 11,
      paddingHorizontal: 20,
      borderRadius: radii.md,
      backgroundColor: colors.primary,
    },
    nextBtnDisabled: {
      opacity: 0.45,
    },
    nextBtnText: {
      fontFamily: fonts.bodyBold,
      fontSize: 13,
      color: '#FFFFFF',
    },
  });
