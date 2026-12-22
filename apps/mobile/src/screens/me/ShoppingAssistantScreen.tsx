/**
 * apps/mobile/src/screens/me/ShoppingAssistantScreen.tsx
 *
 * Mobile port of web ShareTarget.jsx:
 *   - Paste or enter any retail product URL to check recommended size
 *   - Upload or photograph a size chart screenshot (expo-image-picker → Gemini Vision)
 *   - Displays rich recommendation, match confidence, reasoning, warnings
 *   - 1-tap Add to My Closet + Buy on Store
 *   - Graceful 402 / insufficient AI credits handling
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  I18nManager,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import * as Lucide from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { extractUrlFromText } from '@dressapp/api-client';
import { closet, misc } from '@mobile/lib/api';
import { useUserStore } from '@mobile/lib/stores';
import { closetStore } from '@mobile/lib/stores/closetStore';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';
import { PageHeroBanner } from '@mobile/components/common';
import { HelpFloater } from '@mobile/components/help';
import { LanguagePicker } from '@mobile/components/LanguagePicker';
import { SizeResultCard, type SizeAnalysisResult } from '@mobile/components/shopping';

type ShoppingAssistantParams = {
  initialUrl?: string;
  initialTitle?: string;
  initialStore?: string;
  initialImageUri?: string;
};

export function ShoppingAssistantScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<{ ShoppingAssistant: ShoppingAssistantParams }, 'ShoppingAssistant'>>();
  const { user } = useUserStore();
  const isRtl = I18nManager.isRTL;

  const [inputUrl, setInputUrl] = useState(route.params?.initialUrl || '');
  const [loading, setLoading] = useState(false);
  const [uploadingChart, setUploadingChart] = useState(false);
  const [result, setResult] = useState<SizeAnalysisResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isCreditError, setIsCreditError] = useState(false);
  const [addingToCloset, setAddingToCloset] = useState(false);
  const [addedItem, setAddedItem] = useState<any>(null);

  const units = user?.profile?.preferred_units === 'in' ? 'in' : 'cm';
  const measurements = user?.body_measurements || user?.measurements || {};
  const hasMeasurements = Boolean(
    measurements.chest ||
      measurements.waist ||
      measurements.hip ||
      measurements.hips ||
      measurements.foot_length ||
      measurements.shirt_size ||
      measurements.pants_size ||
      measurements.shoe_size,
  );

  const runUrlAnalysis = useCallback(
    async (rawTarget: string, targetTitle?: string) => {
      const clean = extractUrlFromText(rawTarget);
      if (!clean || !/^https?:\/\//i.test(clean)) {
        setErrorMsg(
          t('shareTarget.invalidUrl', {
            defaultValue: 'Please enter a valid product URL (e.g. https://www.zara.com/...)',
          }),
        );
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      setIsCreditError(false);
      setResult(null);
      setAddedItem(null);

      try {
        const data = await misc.analyzeUrl({
          url: clean,
          title: targetTitle || route.params?.initialTitle || undefined,
          user_preferred_units: units,
          language: i18n.language,
        });
        setResult(data);
      } catch (err: any) {
        const status = err?.response?.status;
        const detail = err?.response?.data?.detail;
        if (status === 402 || /credit|quota/i.test(String(detail || ''))) {
          setIsCreditError(true);
          setErrorMsg(
            typeof detail === 'string'
              ? detail
              : t('shoppingHub.insufficientCredits', {
                  defaultValue: 'Not enough AI credits for Gemini size-chart analysis.',
                }),
          );
        } else {
          setErrorMsg(
            typeof detail === 'string'
              ? detail
              : t('shareTarget.errorGeneric', {
                  defaultValue:
                    'Could not analyze this store link. Please try uploading a size chart screenshot.',
                }),
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [route.params?.initialTitle, t, units],
  );

  useEffect(() => {
    if (route.params?.initialUrl) {
      setInputUrl(route.params.initialUrl);
      runUrlAnalysis(route.params.initialUrl, route.params.initialTitle);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.initialUrl]);

  // Auto-analyze screenshots shared via OS Share Sheet (e.g. Share → DressApp from SHEIN/AliExpress)
  useEffect(() => {
    const uri = route.params?.initialImageUri;
    if (!uri) return;
    let cancelled = false;
    (async () => {
      try {
        setUploadingChart(true);
        setErrorMsg(null);
        setIsCreditError(false);
        const normalizedUri = /^(file|content|https?):\/\//i.test(uri) ? uri : `file://${uri}`;
        const res = await fetch(normalizedUri);
        const blob = await res.blob();
        const b64 = await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const val = typeof reader.result === 'string' ? reader.result : '';
            const idx = val.indexOf(',');
            resolve(idx >= 0 ? val.slice(idx + 1) : val || null);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
        if (!cancelled && b64) {
          await analyzeScreenshotBase64(b64);
        } else if (!cancelled) {
          setUploadingChart(false);
          setErrorMsg(
            t('shareTarget.chartError', {
              defaultValue: 'Could not read the shared screenshot. Please pick it from your gallery.',
            }),
          );
        }
      } catch {
        if (!cancelled) {
          setUploadingChart(false);
          setErrorMsg(
            t('shareTarget.chartError', {
              defaultValue: 'Could not read the shared screenshot. Please pick it from your gallery.',
            }),
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.initialImageUri]);

  const handlePasteLink = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      if (!clip || !clip.trim()) {
        Alert.alert(
          t('common.info', { defaultValue: 'Info' }),
          t('shareTarget.clipboardError', {
            defaultValue: 'Clipboard is empty. Please paste a link manually.',
          }),
        );
        return;
      }
      const clean = extractUrlFromText('', clip);
      if (clean && /^https?:\/\//i.test(clean)) {
        setInputUrl(clean);
        runUrlAnalysis(clean);
      } else {
        setInputUrl(clip.trim());
        Alert.alert(
          t('common.info', { defaultValue: 'Info' }),
          t('shareTarget.pastedClipboard', {
            defaultValue: 'Pasted from clipboard. Tap Check Size to proceed.',
          }),
        );
      }
    } catch {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        t('shareTarget.clipboardError', {
          defaultValue: 'Clipboard access denied. Please paste manually.',
        }),
      );
    }
  };

  const analyzeScreenshotBase64 = async (b64: string) => {
    setUploadingChart(true);
    setErrorMsg(null);
    setIsCreditError(false);
    setAddedItem(null);

    try {
      const chartData = await misc.analyzeChart({
        chart_screenshot_b64: b64,
        garment_type: result?.product?.garment_type || undefined,
        store: result?.product?.brand || route.params?.initialStore || undefined,
        page_url: inputUrl || undefined,
        user_preferred_units: units,
        language: i18n.language,
      });

      setResult((prev) => ({
        product: prev?.product || {
          url: inputUrl || '',
          title:
            route.params?.initialTitle ||
            t('shareTarget.customChartTitle', { defaultValue: 'Shared Size Chart' }),
          brand: route.params?.initialStore || t('shareTarget.defaultStore', { defaultValue: 'Store' }),
          store: route.params?.initialStore || t('shareTarget.defaultStore', { defaultValue: 'Store' }),
          garment_type: chartData?.garment_type || undefined,
        },
        recommendation: chartData,
      }));
    } catch (err: any) {
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail;
      if (status === 402 || /credit|quota/i.test(String(detail || ''))) {
        setIsCreditError(true);
        setErrorMsg(
          typeof detail === 'string'
            ? detail
            : t('shoppingHub.insufficientCredits', {
                defaultValue: 'Not enough AI credits for Gemini size-chart analysis.',
              }),
        );
      } else {
        setErrorMsg(
          t('shareTarget.chartError', {
            defaultValue: 'Could not parse size chart from image. Please try a clearer screenshot.',
          }),
        );
      }
    } finally {
      setUploadingChart(false);
    }
  };

  const pickScreenshot = async (mode: 'gallery' | 'camera') => {
    try {
      if (mode === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            t('common.error', { defaultValue: 'Permission Required' }),
            t('closet.cameraPermissionDenied', {
              defaultValue: 'Please allow camera access to photograph a size chart.',
            }),
          );
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.75,
        });
        if (!res.canceled && res.assets?.[0]?.base64) {
          await analyzeScreenshotBase64(res.assets[0].base64);
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert(
            t('common.error', { defaultValue: 'Permission Required' }),
            t('closet.galleryPermissionDenied', {
              defaultValue: 'Please allow photo library access to pick a size chart screenshot.',
            }),
          );
          return;
        }
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.75,
        });
        if (!res.canceled && res.assets?.[0]?.base64) {
          await analyzeScreenshotBase64(res.assets[0].base64);
        }
      }
    } catch {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        t('shareTarget.chartError', {
          defaultValue: 'Could not parse size chart from image. Please try a clearer screenshot.',
        }),
      );
    }
  };

  const handleAddToCloset = async () => {
    if (!result?.product) return;
    const { product, recommendation } = result;
    setAddingToCloset(true);
    try {
      const created = await closet.createItem({
        title: product.title || `${product.brand || 'Store'} Garment`,
        name: product.title,
        brand: product.brand || route.params?.initialStore || 'Retailer',
        category: product.garment_type || 'top',
        size: recommendation?.recommended_size || '',
        price_cents: product.price ? Math.round(parseFloat(product.price) * 100) : undefined,
        currency: product.currency || 'USD',
        source: 'Retail',
        marketplace_intent: 'own',
        original_image_url: product.image_url || undefined,
        image_url: product.image_url || undefined,
      });
      setAddedItem(created);
      if (created?.id) {
        closetStore.upsert(created);
      } else {
        closetStore.refresh().catch(() => {});
      }
      Alert.alert(
        t('common.success', { defaultValue: 'Success' }),
        t('shareTarget.addedSuccess', {
          size: recommendation?.recommended_size || 'item',
          defaultValue: `Added to your closet in size ${recommendation?.recommended_size || ''}!`,
        }),
      );
    } catch {
      Alert.alert(
        t('common.error', { defaultValue: 'Error' }),
        t('shareTarget.addError', { defaultValue: 'Failed to add item to closet.' }),
      );
    } finally {
      setAddingToCloset(false);
    }
  };

  const BackIcon = isRtl ? Lucide.ArrowRight : Lucide.ArrowLeft;
  const isBusy = loading || uploadingChart;

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top']}>
      <PageHeroBanner image={require('@mobile/assets/img/inner6.webp')} minHeight={148}>
        <View style={styles.bannerInner}>
          <View style={[styles.bannerTopRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <TouchableOpacity
              onPress={() => navigation.goBack()}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.back', { defaultValue: 'Back' })}
            >
              <BackIcon size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              {t('shareTarget.title', { defaultValue: 'Check Size from Retail Link' })}
            </Text>
            <View style={{ flexDirection: isRtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
              <LanguagePicker variant="hero" testIdSuffix="shopping-assistant" />
              <HelpFloater screenTopic="shopping-assistant" />
            </View>
          </View>
          <Text style={[styles.bannerSubtitle, isRtl && { textAlign: 'right' }]} numberOfLines={2}>
            {t('shareTarget.subtitle', {
              defaultValue: 'Paste a store link or scan a size chart screenshot for instant fit matching.',
            })}
          </Text>
        </View>
      </PageHeroBanner>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Main Link Checker Card */}
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>
              {t('shareTarget.inputLabel', { defaultValue: 'Store Product Link' })}
            </Text>

            <View style={styles.inputRow}>
              <TextInput
                style={[
                  styles.urlInput,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: colors.border,
                    color: colors.foreground,
                  },
                ]}
                value={inputUrl}
                onChangeText={setInputUrl}
                placeholder="https://www.zara.com/product/..."
                placeholderTextColor={colors.mutedFg}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={!isBusy}
                onSubmitEditing={() => runUrlAnalysis(inputUrl)}
                returnKeyType="go"
              />
              <TouchableOpacity
                style={[
                  styles.checkBtn,
                  { backgroundColor: isBusy || !inputUrl.trim() ? colors.muted : colors.primary },
                ]}
                onPress={() => runUrlAnalysis(inputUrl)}
                disabled={isBusy || !inputUrl.trim()}
                accessibilityRole="button"
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Lucide.Sparkles size={14} color="#FFFFFF" />
                    <Text style={styles.checkBtnText}>
                      {t('shareTarget.checkSize', { defaultValue: 'Check Size' })}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View style={[styles.inputMetaRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={[styles.supportedText, { color: colors.mutedFg }]} numberOfLines={1}>
                {t('shareTarget.supportedStores', {
                  defaultValue: 'Works with Zara, ASOS, H&M, SHEIN, Mango, Uniqlo & more',
                })}
              </Text>
              <TouchableOpacity onPress={handlePasteLink} disabled={isBusy} style={styles.pasteBtn}>
                <Lucide.ClipboardPaste size={13} color={colors.primary} />
                <Text style={[styles.pasteBtnText, { color: colors.primary }]}>
                  {t('shareTarget.pasteLink', { defaultValue: 'Paste Link' })}
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.creditNote, { color: colors.mutedFg }]}>
              {t('shoppingHub.creditNote', {
                defaultValue: 'Uses 1 AI credit only when Gemini reads a size chart. Heuristic matches are free.',
              })}
            </Text>

            {/* Measurements Status Bar */}
            <View
              style={[
                styles.measBar,
                {
                  backgroundColor: colors.secondary,
                  borderColor: colors.border,
                  flexDirection: isRtl ? 'row-reverse' : 'row',
                },
              ]}
            >
              <Lucide.Ruler size={16} color={hasMeasurements ? colors.primary : '#D97706'} />
              <Text style={[styles.measText, { color: colors.foreground }]} numberOfLines={2}>
                {hasMeasurements
                  ? `${t('shareTarget.measurementsActive', {
                      defaultValue: 'Using stored body measurements: ',
                    })}${[
                      measurements.chest ? `${t('profile.chest', { defaultValue: 'Chest' })} ${measurements.chest}cm` : null,
                      measurements.waist ? `${t('profile.waist', { defaultValue: 'Waist' })} ${measurements.waist}cm` : null,
                      measurements.hip || measurements.hips
                        ? `${t('profile.hips', { defaultValue: 'Hips' })} ${measurements.hip || measurements.hips}cm`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}`
                  : t('shareTarget.noMeasurements', {
                      defaultValue: 'No body measurements found. Add them to your profile for exact sizing.',
                    })}
              </Text>
              <TouchableOpacity
                onPress={() => navigation.navigate('MeTab', { screen: 'Profile' })}
                accessibilityRole="button"
              >
                <Text style={[styles.editText, { color: colors.primary }]}>
                  {t('shareTarget.editMeasurements', { defaultValue: 'Edit' })}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Loading State */}
          {isBusy ? (
            <View style={[styles.loadingCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.loadingTitle, { color: colors.foreground }]}>
                {uploadingChart
                  ? t('shareTarget.analyzingScreenshot', {
                      defaultValue: 'Scanning size chart screenshot with Gemini AI…',
                    })
                  : t('shareTarget.readingSizeChart', {
                      defaultValue: 'Connecting to store & scanning size chart…',
                    })}
              </Text>
              <Text style={[styles.loadingSub, { color: colors.mutedFg }]}>
                {t('shareTarget.matchingMeasurements', {
                  defaultValue: 'Matching your body measurements...',
                })}
              </Text>
            </View>
          ) : null}

          {/* Error State */}
          {errorMsg && !isBusy ? (
            <View style={styles.errorCard}>
              <View style={[styles.errorRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                <Lucide.AlertCircle size={18} color="#DC2626" />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={styles.errorTitle}>{errorMsg}</Text>
                  {!isCreditError ? (
                    <Text style={styles.errorHint}>
                      {t('shareTarget.errorHint', {
                        defaultValue:
                          'Tip: You can take a screenshot of the size chart on the retailer page and upload it below.',
                      })}
                    </Text>
                  ) : null}
                </View>
              </View>

              {isCreditError ? (
                <TouchableOpacity
                  style={[styles.uploadPrimaryBtn, { backgroundColor: colors.primary }]}
                  onPress={() => navigation.navigate('MeTab', { screen: 'Pricing' })}
                >
                  <Text style={styles.uploadPrimaryText}>
                    {t('profile.upgradePlan', { defaultValue: 'Get More Credits' })}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.uploadPrimaryBtn, { backgroundColor: colors.primary }]}
                  onPress={() => pickScreenshot('gallery')}
                >
                  <Lucide.Upload size={15} color="#FFFFFF" />
                  <Text style={styles.uploadPrimaryText}>
                    {t('shareTarget.uploadScreenshot', { defaultValue: 'Upload Size Chart Screenshot' })}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}

          {/* Direct Screenshot Upload Card */}
          {!result && !isBusy ? (
            <View
              style={[
                styles.uploadCard,
                { backgroundColor: colors.card, borderColor: colors.primary + '55' },
              ]}
            >
              <View style={[styles.uploadIconCircle, { backgroundColor: colors.primary + '1A' }]}>
                <Lucide.Camera size={24} color={colors.primary} />
              </View>
              <Text style={[styles.uploadTitle, { color: colors.foreground }]}>
                {t('shareTarget.uploadDirectTitle', {
                  defaultValue: 'Have a Screenshot of the Size Chart?',
                })}
              </Text>
              <Text style={[styles.uploadSubtitle, { color: colors.mutedFg }]}>
                {t('shareTarget.uploadDirectSubtitle', {
                  defaultValue:
                    'Take or pick a photo of the size chart from AliExpress, Zara, or any store to check your size.',
                })}
              </Text>
              <View style={styles.uploadButtonsRow}>
                <TouchableOpacity
                  style={[styles.uploadPrimaryBtn, { backgroundColor: colors.primary, flex: 1 }]}
                  onPress={() => pickScreenshot('gallery')}
                  accessibilityRole="button"
                >
                  <Lucide.Image size={15} color="#FFFFFF" />
                  <Text style={styles.uploadPrimaryText}>
                    {t('shoppingHub.chooseFromGallery', { defaultValue: 'Choose Photo' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.uploadOutlineBtn,
                    { borderColor: colors.border, backgroundColor: colors.secondary, flex: 1 },
                  ]}
                  onPress={() => pickScreenshot('camera')}
                  accessibilityRole="button"
                >
                  <Lucide.Camera size={15} color={colors.foreground} />
                  <Text style={[styles.uploadOutlineText, { color: colors.foreground }]}>
                    {t('shoppingHub.takePhoto', { defaultValue: 'Take Photo' })}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* Result Card */}
          {result && !isBusy ? (
            <View style={{ gap: spacing.sm }}>
              <SizeResultCard
                result={result}
                fallbackStoreName={route.params?.initialStore}
                addingToCloset={addingToCloset}
                addedItem={addedItem}
                uploadingScreenshot={uploadingChart}
                onAddToCloset={handleAddToCloset}
                onUploadScreenshot={() => pickScreenshot('gallery')}
                onViewInCloset={(itemId) =>
                  navigation.navigate('ClosetTab', { screen: 'ItemDetail', params: { itemId } })
                }
              />

              <TouchableOpacity
                style={styles.resetBtn}
                onPress={() => {
                  setResult(null);
                  setInputUrl('');
                  setErrorMsg(null);
                  setAddedItem(null);
                }}
              >
                <Lucide.RotateCcw size={14} color={colors.mutedFg} />
                <Text style={[styles.resetText, { color: colors.mutedFg }]}>
                  {t('shareTarget.checkAnother', { defaultValue: 'Check Another Link' })}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Quick link to Shopping Hub */}
          <TouchableOpacity
            style={[styles.hubLinkCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => navigation.navigate('ShoppingHub')}
            accessibilityRole="button"
          >
            <Lucide.Globe size={18} color={colors.primary} />
            <Text style={[styles.hubLinkText, { color: colors.foreground }]}>
              {t('shoppingHub.openHub', { defaultValue: 'Shopping Hub' })}
            </Text>
            <Lucide.ChevronRight size={16} color={colors.mutedFg} />
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  bannerInner: {
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.xs,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: {
    flex: 1,
    color: '#FFFFFF',
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.lg,
  },
  bannerSubtitle: {
    color: 'rgba(255,255,255,0.88)',
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    lineHeight: 17,
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: 140,
    gap: spacing.md,
  },
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm,
  },
  inputLabel: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  inputRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    alignItems: 'center',
  },
  urlInput: {
    flex: 1,
    height: 42,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'left',
  },
  checkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 42,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm + 4,
  },
  checkBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  inputMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  supportedText: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  pasteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
  },
  pasteBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  creditNote: {
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 14,
  },
  measBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.sm,
    marginTop: 2,
  },
  measText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 16,
  },
  editText: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  loadingCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  loadingTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  loadingSub: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'center',
  },
  errorCard: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: radii.xl,
    padding: spacing.md,
    gap: spacing.sm,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs + 2,
  },
  errorTitle: {
    color: '#991B1B',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  errorHint: {
    color: '#7F1D1D',
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 15,
  },
  uploadCard: {
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  uploadIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  uploadTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
    textAlign: 'center',
  },
  uploadSubtitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'center',
    lineHeight: 17,
  },
  uploadButtonsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    marginTop: spacing.xs,
  },
  uploadPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
  },
  uploadPrimaryText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  uploadOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
  },
  uploadOutlineText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.xs + 2,
  },
  resetText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  hubLinkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
  },
  hubLinkText: {
    flex: 1,
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
});
