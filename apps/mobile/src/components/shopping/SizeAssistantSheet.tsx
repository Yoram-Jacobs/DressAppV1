/**
 * apps/mobile/src/components/shopping/SizeAssistantSheet.tsx
 *
 * Ultra-simple, silent Size Assistant sheet shown over StoreWebViewBrowser:
 *   - Automatically runs on open: locating & opening the store's Size Guide,
 *     reading the chart (HTML table, ARIA/div grid, or size-chart <img>),
 *     and matching it against the user's saved body measurements.
 *   - Displays ONE clean answer card (Size + Match % + reasoning + alternatives).
 *   - Only offers manual Choose Photo / Take Photo when auto-detection fails.
 *   - Keeps Profile Size estimates & Brand Fit Tip compact at the bottom.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  I18nManager,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Lucide from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { calculateBrandSizes, getBrandFitTipKey } from '@dressapp/api-client';
import { closet, misc } from '@mobile/lib/api';
import { closetStore } from '@mobile/lib/stores/closetStore';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';
import { SizeResultCard, type SizeAnalysisResult } from './SizeResultCard';

export interface ShoppingStoreInfo {
  id: string;
  name: string;
  domain: string;
  url: string;
  color?: string;
  logoText?: string;
  category?: string;
  isFrameProtected?: boolean;
}

export interface AutoSizeChartData {
  found: boolean;
  autoOpened: boolean;
  triggerLabel?: string;
  text: string | null;
  imageUrls: string[];
  pageTitle?: string | null;
  productImage?: string | null;
  garmentType?: string | null;
  price?: string | null;
  currency?: string | null;
  url?: string;
}

export type AutoSizeStage = 'locating' | 'opening' | 'reading' | 'capturing' | 'matching' | 'done';

interface SizeAssistantSheetProps {
  visible: boolean;
  store: ShoppingStoreInfo | null;
  currentUrl: string;
  user: any;
  liveStage: AutoSizeStage;
  onStageChange: (stage: AutoSizeStage) => void;
  onClose: () => void;
  onOpenMeasurements?: () => void;
  onOpenPricing?: () => void;
  onViewInCloset?: (itemId: string) => void;
  runAutoFindChart: () => Promise<AutoSizeChartData>;
  getViewportSnapshot?: () => string | null;
}

async function fetchImageUrlAsBase64(imageUrl: string): Promise<string | null> {
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const val = typeof reader.result === 'string' ? reader.result : '';
        const comma = val.indexOf(',');
        resolve(comma >= 0 ? val.slice(comma + 1) : val || null);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function SizeAssistantSheet({
  visible,
  store,
  currentUrl,
  user,
  liveStage,
  onStageChange,
  onClose,
  onOpenMeasurements,
  onOpenPricing,
  onViewInCloset,
  runAutoFindChart,
  getViewportSnapshot,
}: SizeAssistantSheetProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isRtl = I18nManager.isRTL;

  const autoRunIdRef = useRef(0);

  const [busy, setBusy] = useState(false);
  const [detectedImages, setDetectedImages] = useState<string[]>([]);
  const [analyzingImageUrl, setAnalyzingImageUrl] = useState<string | null>(null);
  const [autoOpenedLabel, setAutoOpenedLabel] = useState<string | null>(null);
  const [pageMeta, setPageMeta] = useState<{ title?: string | null; image?: string | null; garmentType?: string | null; price?: string | null; currency?: string | null }>({});
  const [result, setResult] = useState<SizeAnalysisResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isCreditError, setIsCreditError] = useState(false);
  const [addingToCloset, setAddingToCloset] = useState(false);
  const [addedItem, setAddedItem] = useState<any>(null);
  const [showProfileSizes, setShowProfileSizes] = useState(false);

  const units = user?.profile?.preferred_units === 'in' ? 'in' : 'cm';

  const handleApiError = (err: any, fallbackKey: string, fallbackText: string) => {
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
      setErrorMsg(typeof detail === 'string' ? detail : t(fallbackKey, { defaultValue: fallbackText }));
    }
  };

  const executeSilentFind = async () => {
    const runId = ++autoRunIdRef.current;
    setBusy(true);
    setErrorMsg(null);
    setIsCreditError(false);
    setResult(null);
    setAddedItem(null);
    setDetectedImages([]);
    setAutoOpenedLabel(null);
    onStageChange('locating');

    try {
      const dom = await runAutoFindChart();
      if (runId !== autoRunIdRef.current) return;

      const meta = {
        title: dom.pageTitle || null,
        image: dom.productImage || null,
        garmentType: dom.garmentType || null,
        price: dom.price || null,
        currency: dom.currency || null,
      };
      setPageMeta(meta);
      if (dom.autoOpened && dom.triggerLabel) {
        setAutoOpenedLabel(dom.triggerLabel);
      }

      // 1. Structured HTML table or ARIA/div grid → analyze silently!
      if (dom.text && dom.text.trim().length > 20) {
        onStageChange('matching');
        const chartRes = await misc.analyzeChart({
          chart_text: dom.text,
          garment_type: dom.garmentType || undefined,
          store: store?.name,
          page_url: dom.url || currentUrl || store?.url,
          page_title: dom.pageTitle || undefined,
          user_preferred_units: units,
          language: i18n.language,
        });
        if (runId !== autoRunIdRef.current) return;
        setResult({
          product: {
            url: dom.url || currentUrl || store?.url,
            title: dom.pageTitle || `${store?.name || 'Store'} Item`,
            brand: store?.name,
            store: store?.name,
            image_url: dom.productImage || undefined,
            price: dom.price || undefined,
            currency: dom.currency || undefined,
            garment_type: chartRes?.garment_type || dom.garmentType || undefined,
          },
          recommendation: chartRes,
        });
        onStageChange('done');
        return;
      }

      // 2. Explicit size-chart <img> found (e.g. AliExpress) → analyze top chart image silently!
      if (Array.isArray(dom.imageUrls) && dom.imageUrls.length > 0) {
        setDetectedImages(dom.imageUrls);
        onStageChange('matching');
        const firstB64 = await fetchImageUrlAsBase64(dom.imageUrls[0]);
        if (runId !== autoRunIdRef.current) return;
        if (firstB64) {
          const chartRes = await misc.analyzeChart({
            chart_screenshot_b64: firstB64,
            garment_type: dom.garmentType || undefined,
            store: store?.name,
            page_url: dom.url || currentUrl || store?.url,
            page_title: dom.pageTitle || undefined,
            user_preferred_units: units,
            language: i18n.language,
          });
          if (runId !== autoRunIdRef.current) return;
          setResult({
            product: {
              url: dom.url || currentUrl || store?.url,
              title: dom.pageTitle || `${store?.name || 'Store'} Item`,
              brand: store?.name,
              store: store?.name,
              image_url: dom.productImage || undefined,
              price: dom.price || undefined,
              currency: dom.currency || undefined,
              garment_type: chartRes?.garment_type || dom.garmentType || undefined,
            },
            recommendation: chartRes,
          });
          onStageChange('done');
          return;
        }
      }

      // 3. Automatic viewport pixel capture (handles canvas/SVG/custom-rendered charts silently!)
      const snapB64 = getViewportSnapshot?.() || null;
      if (snapB64) {
        onStageChange('capturing');
        const chartRes = await misc.analyzeChart({
          chart_screenshot_b64: snapB64,
          garment_type: dom.garmentType || undefined,
          store: store?.name,
          page_url: dom.url || currentUrl || store?.url,
          page_title: dom.pageTitle || undefined,
          user_preferred_units: units,
          language: i18n.language,
        });
        if (runId !== autoRunIdRef.current) return;
        if (chartRes?.recommended_size) {
          setResult({
            product: {
              url: dom.url || currentUrl || store?.url,
              title: dom.pageTitle || `${store?.name || 'Store'} Item`,
              brand: store?.name,
              store: store?.name,
              image_url: dom.productImage || undefined,
              price: dom.price || undefined,
              currency: dom.currency || undefined,
              garment_type: chartRes?.garment_type || dom.garmentType || undefined,
            },
            recommendation: chartRes,
          });
          onStageChange('done');
          return;
        }
      }

      // 4. No chart detected — tell the user concisely and surface 1-tap photo upload
      onStageChange('done');
      setShowProfileSizes(true);
      setErrorMsg(
        t('shoppingHub.noAutoChartFound', {
          store: store?.name || 'this store',
          defaultValue:
            "Couldn't detect an open size chart automatically. Open the store's Size Guide and tap Re-check, or upload a screenshot.",
        }),
      );
    } catch (err: any) {
      if (runId !== autoRunIdRef.current) return;
      onStageChange('done');
      handleApiError(
        err,
        'shoppingHub.analysisFailed',
        'Could not analyze this size chart. Try uploading a screenshot.',
      );
    } finally {
      if (runId === autoRunIdRef.current) {
        setBusy(false);
      }
    }
  };

  // Auto-run silently the moment the user taps "Find Size"
  useEffect(() => {
    if (visible && store) {
      executeSilentFind();
    } else {
      autoRunIdRef.current++;
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!store) return null;

  const brandSizes = calculateBrandSizes(store.id, user);
  const measurements = user?.body_measurements || user?.measurements || {};
  const hasMeasurements = brandSizes.hasCustomMeasurements;
  const fitTipKey = getBrandFitTipKey(store.id);

  const stageLabel = (() => {
    switch (liveStage) {
      case 'opening':
        return t('shoppingHub.stageOpening', { defaultValue: 'Opening size guide…' });
      case 'reading':
        return t('shoppingHub.stageReading', { defaultValue: 'Reading size chart…' });
      case 'capturing':
        return t('shoppingHub.stageCapturing', { defaultValue: 'Scanning visible chart…' });
      case 'matching':
        return t('shareTarget.matchingMeasurements', { defaultValue: 'Matching your body measurements…' });
      default:
        return t('shoppingHub.stageLocating', { defaultValue: 'Locating size guide…' });
    }
  })();

  const handleAnalyzeSpecificImage = async (imgUrl: string) => {
    setBusy(true);
    setAnalyzingImageUrl(imgUrl);
    setErrorMsg(null);
    setIsCreditError(false);
    setResult(null);
    setAddedItem(null);
    onStageChange('matching');
    try {
      const b64 = await fetchImageUrlAsBase64(imgUrl);
      if (!b64) {
        setErrorMsg(
          t('shareTarget.chartError', {
            defaultValue: 'Could not read that chart image directly. Try uploading a screenshot.',
          }),
        );
        return;
      }
      const chartRes = await misc.analyzeChart({
        chart_screenshot_b64: b64,
        garment_type: pageMeta.garmentType || undefined,
        store: store.name,
        page_url: currentUrl || store.url,
        page_title: pageMeta.title || undefined,
        user_preferred_units: units,
        language: i18n.language,
      });
      setResult({
        product: {
          url: currentUrl || store.url,
          title: pageMeta.title || `${store.name} Item`,
          brand: store.name,
          store: store.name,
          image_url: pageMeta.image || undefined,
          price: pageMeta.price || undefined,
          currency: pageMeta.currency || undefined,
          garment_type: chartRes?.garment_type || pageMeta.garmentType || undefined,
        },
        recommendation: chartRes,
      });
    } catch (err: any) {
      handleApiError(err, 'shareTarget.chartError', 'Could not parse size chart from image.');
    } finally {
      setBusy(false);
      setAnalyzingImageUrl(null);
      onStageChange('done');
    }
  };

  const pickScreenshot = async (mode: 'gallery' | 'camera') => {
    try {
      if (mode === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return;
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) return;
      }
      const res =
        mode === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.75 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.75 });

      if (!res.canceled && res.assets?.[0]?.base64) {
        setBusy(true);
        setErrorMsg(null);
        setIsCreditError(false);
        setResult(null);
        setAddedItem(null);
        onStageChange('matching');
        try {
          const chartRes = await misc.analyzeChart({
            chart_screenshot_b64: res.assets[0].base64,
            garment_type: pageMeta.garmentType || undefined,
            store: store.name,
            page_url: currentUrl || store.url,
            page_title: pageMeta.title || undefined,
            user_preferred_units: units,
            language: i18n.language,
          });
          setResult({
            product: {
              url: currentUrl || store.url,
              title: pageMeta.title || `${store.name} Item`,
              brand: store.name,
              store: store.name,
              image_url: pageMeta.image || undefined,
              price: pageMeta.price || undefined,
              currency: pageMeta.currency || undefined,
              garment_type: chartRes?.garment_type || pageMeta.garmentType || undefined,
            },
            recommendation: chartRes,
          });
        } catch (err: any) {
          handleApiError(err, 'shareTarget.chartError', 'Could not parse size chart from image.');
        } finally {
          setBusy(false);
          onStageChange('done');
        }
      }
    } catch {
      setErrorMsg(t('shareTarget.chartError', { defaultValue: 'Could not parse size chart from image.' }));
    }
  };

  const handleAddToCloset = async () => {
    if (!result?.product?.image_url) return;
    const { product, recommendation } = result;
    setAddingToCloset(true);
    try {
      const created = await closet.createItem({
        title: product.title || `${store.name} Garment`,
        name: product.title,
        brand: product.brand || store.name,
        category: product.garment_type || 'top',
        size: recommendation?.recommended_size || '',
        price_cents: product.price ? Math.round(parseFloat(product.price) * 100) : undefined,
        currency: product.currency || 'USD',
        source: 'Retail',
        marketplace_intent: 'own',
        original_image_url: product.image_url,
        image_url: product.image_url,
      });
      setAddedItem(created);
      if (created?.id) closetStore.upsert(created);
      else closetStore.refresh().catch(() => {});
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

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={styles.backdropDismiss} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {/* Compact Header */}
          <View style={[styles.header, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={[styles.headerLeft, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={styles.sparkleBadge}>
                <Lucide.Sparkles size={16} color="#38BDF8" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {t('shoppingHub.findMySize', { defaultValue: 'Your Size' })} · {store.name}
                </Text>
                <Text style={styles.headerSub} numberOfLines={1}>
                  {hasMeasurements
                    ? `${t('profile.chest', { defaultValue: 'Chest' })} ${measurements.chest || '--'}cm · ${t('profile.waist', { defaultValue: 'Waist' })} ${measurements.waist || '--'}cm`
                    : t('shoppingHub.noMeasurementsSaved', { defaultValue: 'No profile measurements saved' })}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
            >
              <Lucide.X size={18} color="#E2E8F0" />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={[
              styles.body,
              { paddingBottom: Math.max(insets.bottom, 20) + 18 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {/* Automatic Progress State */}
            {busy ? (
              <View style={[styles.progressBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.progressTitle, { color: colors.foreground }]}>{stageLabel}</Text>
                <Text style={[styles.progressSub, { color: colors.mutedFg }]}>
                  {t('shoppingHub.creditNote', {
                    defaultValue: 'Uses 1 AI credit only when Gemini reads a size chart. Heuristic matches are free.',
                  })}
                </Text>
              </View>
            ) : null}

            {/* Clean Result Card */}
            {!busy && result ? (
              <View style={{ gap: spacing.xs + 2 }}>
                {autoOpenedLabel ? (
                  <Text style={[styles.autoOpenedNote, { color: colors.mutedFg }]}>
                    ✓ {t('shoppingHub.autoOpenedChart', {
                      label: autoOpenedLabel,
                      defaultValue: `Auto-opened "${autoOpenedLabel}"`,
                    })}
                  </Text>
                ) : null}
                <SizeResultCard
                  result={result}
                  fallbackStoreName={store.name}
                  addingToCloset={addingToCloset}
                  addedItem={addedItem}
                  uploadingScreenshot={busy}
                  onAddToCloset={handleAddToCloset}
                  onUploadScreenshot={() => pickScreenshot('gallery')}
                  onViewInCloset={(itemId) => onViewInCloset?.(itemId)}
                />
              </View>
            ) : null}

            {/* Detected Chart Images (only shown if multiple explicit chart images exist) */}
            {!busy && detectedImages.length > 1 ? (
              <View style={{ gap: 6 }}>
                <Text style={[styles.smallLabel, { color: colors.mutedFg }]}>
                  {t('shoppingHub.tapChartImage', {
                    defaultValue: 'Other size chart images on this page',
                  })}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbRow}>
                  {detectedImages.map((imgUrl) => {
                    const isBusyThis = analyzingImageUrl === imgUrl;
                    return (
                      <TouchableOpacity
                        key={imgUrl}
                        style={[styles.thumbCard, { borderColor: isBusyThis ? colors.primary : colors.border }]}
                        onPress={() => handleAnalyzeSpecificImage(imgUrl)}
                      >
                        <Image source={{ uri: imgUrl }} style={styles.thumbImg} contentFit="cover" />
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {/* Concise Error / Fallback */}
            {!busy && errorMsg ? (
              <View style={styles.errorBox}>
                <View style={[styles.errorRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Lucide.AlertCircle size={16} color="#B45309" />
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
                {isCreditError && onOpenPricing ? (
                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.primary }]} onPress={onOpenPricing}>
                    <Text style={styles.actionBtnText}>
                      {t('profile.upgradePlan', { defaultValue: 'Get More Credits' })}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* Re-check + Manual Upload Row (minimal, clean) */}
            {!busy ? (
              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { backgroundColor: colors.secondary, borderColor: colors.border, flex: 1 }]}
                  onPress={executeSilentFind}
                  accessibilityRole="button"
                >
                  <Lucide.RotateCw size={14} color={colors.primary} />
                  <Text style={[styles.secondaryBtnText, { color: colors.foreground }]} numberOfLines={1}>
                    {t('common.retry', { defaultValue: 'Re-check' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { backgroundColor: colors.secondary, borderColor: colors.border, flex: 1 }]}
                  onPress={() => pickScreenshot('gallery')}
                  accessibilityRole="button"
                >
                  <Lucide.Upload size={14} color={colors.primary} />
                  <Text style={[styles.secondaryBtnText, { color: colors.foreground }]} numberOfLines={1}>
                    {t('shoppingHub.chooseFromGallery', { defaultValue: 'Screenshot' })}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { backgroundColor: colors.secondary, borderColor: colors.border, width: 44, flex: 0 }]}
                  onPress={() => pickScreenshot('camera')}
                  accessibilityRole="button"
                  accessibilityLabel={t('shoppingHub.takePhoto', { defaultValue: 'Take Photo' })}
                >
                  <Lucide.Camera size={15} color={colors.primary} />
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Collapsible Profile Sizes & Brand Fit Tip */}
            <TouchableOpacity
              style={[styles.collapseToggle, { borderColor: colors.border }]}
              onPress={() => setShowProfileSizes((v) => !v)}
            >
              <Lucide.Ruler size={14} color={colors.mutedFg} />
              <Text style={[styles.collapseText, { color: colors.mutedFg }]}>
                {t('shoppingHub.brandSizeGuide', {
                  store: store.name,
                  defaultValue: `${store.name} Personalized Size Guide`,
                })}
              </Text>
              {showProfileSizes ? (
                <Lucide.ChevronUp size={15} color={colors.mutedFg} />
              ) : (
                <Lucide.ChevronDown size={15} color={colors.mutedFg} />
              )}
            </TouchableOpacity>

            {showProfileSizes ? (
              <View style={{ gap: spacing.xs + 2 }}>
                <View style={styles.sizeGrid}>
                  <View style={[styles.sizeTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                    <Text style={[styles.sizeLabel, { color: colors.mutedFg }]} numberOfLines={1}>
                      {t('shoppingHub.topSize', { defaultValue: 'Top / Shirt' })}
                    </Text>
                    <Text style={[styles.sizeValue, { color: colors.primary }]}>{brandSizes.topSize}</Text>
                  </View>
                  <View style={[styles.sizeTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                    <Text style={[styles.sizeLabel, { color: colors.mutedFg }]} numberOfLines={1}>
                      {t('shoppingHub.bottomSize', { defaultValue: 'Bottoms / Pants' })}
                    </Text>
                    <Text style={[styles.sizeValue, { color: colors.primary }]}>{brandSizes.bottomSize}</Text>
                  </View>
                  <View style={[styles.sizeTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                    <Text style={[styles.sizeLabel, { color: colors.mutedFg }]} numberOfLines={1}>
                      {t('shoppingHub.shoeSize', { defaultValue: 'Footwear' })}
                    </Text>
                    <Text style={[styles.sizeValue, { color: colors.primary }]}>{brandSizes.shoeSize}</Text>
                  </View>
                </View>
                <View style={[styles.tipBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                  <Text style={[styles.tipText, { color: colors.mutedFg }]}>
                    {t(fitTipKey, {
                      defaultValue: 'Standard international sizing matching your physical body measurements.',
                    })}
                  </Text>
                  {!hasMeasurements && onOpenMeasurements ? (
                    <TouchableOpacity onPress={onOpenMeasurements}>
                      <Text style={[styles.editLink, { color: colors.primary }]}>
                        {t('shoppingHub.addMeasurements', { defaultValue: 'Add Measurements' })}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
  },
  sheet: {
    maxHeight: '82%',
    borderTopLeftRadius: radii['2xl'],
    borderTopRightRadius: radii['2xl'],
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  header: {
    backgroundColor: '#0F172A',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  sparkleBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm + 1,
  },
  headerSub: {
    color: '#CBD5E1',
    fontFamily: fonts.body,
    fontSize: 11,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  progressBox: {
    borderRadius: radii.xl,
    borderWidth: 1,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
  },
  progressTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm + 1,
  },
  progressSub: {
    fontFamily: fonts.body,
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 15,
  },
  autoOpenedNote: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    paddingHorizontal: 2,
  },
  smallLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
  },
  thumbRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  thumbCard: {
    width: 82,
    height: 98,
    borderRadius: radii.md,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  thumbImg: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
  },
  errorBox: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.sm + 2,
    gap: spacing.xs + 2,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  errorText: {
    flex: 1,
    color: '#78350F',
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
    lineHeight: 16,
  },
  actionBtn: {
    height: 36,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 40,
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingHorizontal: 10,
  },
  secondaryBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  collapseToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
  },
  collapseText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 11.5,
  },
  sizeGrid: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  sizeTile: {
    flex: 1,
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
  },
  sizeLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
  },
  sizeValue: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.md,
  },
  tipBox: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.sm,
    gap: 6,
  },
  tipText: {
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 16,
  },
  editLink: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
});
