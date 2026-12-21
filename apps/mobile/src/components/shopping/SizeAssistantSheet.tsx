/**
 * apps/mobile/src/components/shopping/SizeAssistantSheet.tsx
 *
 * Clean, single-purpose Size Assistant sheet shown over StoreWebViewBrowser:
 *   - Personalized Brand Size Guide (Top / Bottoms / Footwear) + Brand Fit Tip
 *   - ONE primary action: "Check Current Page Size" (reads structured DOM table
 *     with garment_type & product image preview — no duplicate URL bar!)
 *   - Shows in-page chart image picker ONLY when genuine chart-keyword images exist
 *   - Direct Gallery / Camera screenshot upload right in the sheet (no bouncing
 *     to another screen that repeats the blocked yellow banner!)
 */

import React, { useEffect, useState } from 'react';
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
import {
  calculateBrandSizes,
  getBrandFitTipKey,
} from '@dressapp/api-client';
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

export interface ExtractedDomChartData {
  text: string | null;
  imageUrls: string[];
  pageTitle?: string | null;
  productImage?: string | null;
  garmentType?: string | null;
}

interface SizeAssistantSheetProps {
  visible: boolean;
  store: ShoppingStoreInfo | null;
  currentUrl: string;
  user: any;
  onClose: () => void;
  onOpenMeasurements?: () => void;
  onOpenPricing?: () => void;
  onViewInCloset?: (itemId: string) => void;
  requestDomChart?: () => Promise<ExtractedDomChartData>;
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
  onClose,
  onOpenMeasurements,
  onOpenPricing,
  onViewInCloset,
  requestDomChart,
}: SizeAssistantSheetProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isRtl = I18nManager.isRTL;

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingImageUrl, setAnalyzingImageUrl] = useState<string | null>(null);
  const [detectedImages, setDetectedImages] = useState<string[]>([]);
  const [pageMeta, setPageMeta] = useState<{ title?: string | null; image?: string | null; garmentType?: string | null }>({});
  const [result, setResult] = useState<SizeAnalysisResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isCreditError, setIsCreditError] = useState(false);
  const [addingToCloset, setAddingToCloset] = useState(false);
  const [addedItem, setAddedItem] = useState<any>(null);

  useEffect(() => {
    if (visible) {
      setErrorMsg(null);
      setIsCreditError(false);
      // Silently scan the open page for genuine chart-keyword images & product metadata
      if (requestDomChart) {
        requestDomChart()
          .then((dom) => {
            setDetectedImages(Array.isArray(dom?.imageUrls) ? dom.imageUrls : []);
            setPageMeta({
              title: dom?.pageTitle || null,
              image: dom?.productImage || null,
              garmentType: dom?.garmentType || null,
            });
          })
          .catch(() => setDetectedImages([]));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentUrl]);

  if (!store) return null;

  const brandSizes = calculateBrandSizes(store.id, user);
  const measurements = user?.body_measurements || user?.measurements || {};
  const hasMeasurements = brandSizes.hasCustomMeasurements;
  const fitTipKey = getBrandFitTipKey(store.id);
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

  const handleCheckCurrentPage = async () => {
    setAnalyzing(true);
    setErrorMsg(null);
    setIsCreditError(false);
    setResult(null);
    setAddedItem(null);

    try {
      let domData: ExtractedDomChartData | null = null;
      if (requestDomChart) {
        domData = await requestDomChart();
        setDetectedImages(Array.isArray(domData?.imageUrls) ? domData.imageUrls : []);
        setPageMeta({
          title: domData?.pageTitle || null,
          image: domData?.productImage || null,
          garmentType: domData?.garmentType || null,
        });
      }

      // 1. Live structured DOM table (e.g. open SHEIN / Zara / ASOS Size Guide modal)
      if (domData?.text && domData.text.trim().length > 20) {
        const chartRes = await misc.analyzeChart({
          chart_text: domData.text,
          garment_type: domData.garmentType || undefined,
          store: store.name,
          page_url: currentUrl || store.url,
          page_title: domData.pageTitle || undefined,
          user_preferred_units: units,
        });
        setResult({
          product: {
            url: currentUrl || store.url,
            title: domData.pageTitle || `${store.name} Item`,
            brand: store.name,
            store: store.name,
            image_url: domData.productImage || undefined,
            garment_type: chartRes?.garment_type || domData.garmentType || undefined,
          },
          recommendation: chartRes,
        });
        return;
      }

      // 2. Fallback: server URL fetch (only useful for stores with public static size charts)
      if (currentUrl) {
        const data = await misc.analyzeUrl({
          url: currentUrl,
          title: domData?.pageTitle || undefined,
          user_preferred_units: units,
        });
        setResult(data);
      } else {
        setErrorMsg(
          t('shareTarget.manualNeededDesc', {
            defaultValue:
              'Open the Size Guide on this page and tap Check Current Page Size again, or upload a screenshot below.',
          }),
        );
      }
    } catch (err: any) {
      handleApiError(
        err,
        'shoppingHub.analysisFailed',
        'Could not find a size chart on this page. Open the Size Guide popup or upload a screenshot below.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAnalyzeInPageImage = async (imgUrl: string) => {
    setAnalyzing(true);
    setAnalyzingImageUrl(imgUrl);
    setErrorMsg(null);
    setIsCreditError(false);
    setResult(null);
    setAddedItem(null);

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
      });
      setResult({
        product: {
          url: currentUrl || store.url,
          title: pageMeta.title || `${store.name} Item`,
          brand: store.name,
          store: store.name,
          image_url: pageMeta.image || undefined,
          garment_type: chartRes?.garment_type || pageMeta.garmentType || undefined,
        },
        recommendation: chartRes,
      });
    } catch (err: any) {
      handleApiError(
        err,
        'shareTarget.chartError',
        'Could not parse size chart from image. Please try a clearer screenshot.',
      );
    } finally {
      setAnalyzing(false);
      setAnalyzingImageUrl(null);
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
        setAnalyzing(true);
        setErrorMsg(null);
        setIsCreditError(false);
        setResult(null);
        setAddedItem(null);
        try {
          const chartRes = await misc.analyzeChart({
            chart_screenshot_b64: res.assets[0].base64,
            garment_type: pageMeta.garmentType || undefined,
            store: store.name,
            page_url: currentUrl || store.url,
            page_title: pageMeta.title || undefined,
            user_preferred_units: units,
          });
          setResult({
            product: {
              url: currentUrl || store.url,
              title: pageMeta.title || `${store.name} Item`,
              brand: store.name,
              store: store.name,
              image_url: pageMeta.image || undefined,
              garment_type: chartRes?.garment_type || pageMeta.garmentType || undefined,
            },
            recommendation: chartRes,
          });
        } catch (err: any) {
          handleApiError(
            err,
            'shareTarget.chartError',
            'Could not parse size chart from image. Please try a clearer screenshot.',
          );
        } finally {
          setAnalyzing(false);
        }
      }
    } catch {
      setErrorMsg(
        t('shareTarget.chartError', {
          defaultValue: 'Could not parse size chart from image. Please try a clearer screenshot.',
        }),
      );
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
          {/* Header */}
          <View style={[styles.header, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
            <View style={[styles.headerLeft, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <View style={styles.sparkleBadge}>
                <Lucide.Ruler size={16} color="#38BDF8" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {t('shoppingHub.storeAssistant', {
                    store: store.name,
                    defaultValue: `${store.name} Size Assistant`,
                  })}
                </Text>
                <Text style={styles.headerSub} numberOfLines={1}>
                  {hasMeasurements
                    ? `${t('profile.chest', { defaultValue: 'Chest' })}: ${measurements.chest || '--'}cm · ${t('profile.waist', { defaultValue: 'Waist' })}: ${measurements.waist || '--'}cm`
                    : t('shoppingHub.noMeasurementsSaved', {
                        defaultValue: 'No profile measurements saved',
                      })}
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
              { paddingBottom: Math.max(insets.bottom, 20) + 20 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {/* Brand Size Guide 3-col grid */}
            <View style={styles.sizeGrid}>
              <View style={[styles.sizeTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.sizeLabel, { color: colors.mutedFg }]} numberOfLines={1}>
                  {t('shoppingHub.topSize', { defaultValue: 'Top / Shirt' })}
                </Text>
                <Text style={[styles.sizeValue, { color: colors.primary }]}>{brandSizes.topSize}</Text>
                {brandSizes.chest ? (
                  <Text style={[styles.sizeHint, { color: colors.mutedFg }]}>{brandSizes.chest}cm</Text>
                ) : null}
              </View>
              <View style={[styles.sizeTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.sizeLabel, { color: colors.mutedFg }]} numberOfLines={1}>
                  {t('shoppingHub.bottomSize', { defaultValue: 'Bottoms / Pants' })}
                </Text>
                <Text style={[styles.sizeValue, { color: colors.primary }]}>{brandSizes.bottomSize}</Text>
                {brandSizes.waist ? (
                  <Text style={[styles.sizeHint, { color: colors.mutedFg }]}>{brandSizes.waist}cm</Text>
                ) : null}
              </View>
              <View style={[styles.sizeTile, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.sizeLabel, { color: colors.mutedFg }]} numberOfLines={1}>
                  {t('shoppingHub.shoeSize', { defaultValue: 'Footwear' })}
                </Text>
                <Text style={[styles.sizeValue, { color: colors.primary }]}>{brandSizes.shoeSize}</Text>
                {brandSizes.footLength ? (
                  <Text style={[styles.sizeHint, { color: colors.mutedFg }]}>{brandSizes.footLength}cm</Text>
                ) : null}
              </View>
            </View>

            {/* Brand Fit Advice */}
            <View
              style={[
                styles.tipBox,
                {
                  backgroundColor: colors.secondary,
                  borderColor: colors.border,
                  flexDirection: isRtl ? 'row-reverse' : 'row',
                },
              ]}
            >
              <Lucide.Sparkles size={15} color={colors.primary} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[styles.tipTitle, { color: colors.foreground }]}>
                  {t('shoppingHub.fitTip', { defaultValue: 'Brand Fit Advice' })}
                </Text>
                <Text style={[styles.tipText, { color: colors.mutedFg }]}>
                  {t(fitTipKey, {
                    defaultValue: 'Standard international sizing matching your physical body measurements.',
                  })}
                </Text>
              </View>
              {!hasMeasurements && onOpenMeasurements ? (
                <TouchableOpacity onPress={onOpenMeasurements}>
                  <Text style={[styles.editLink, { color: colors.primary }]}>
                    {t('shareTarget.editMeasurements', { defaultValue: 'Edit' })}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* ONE Clear Primary Action: Check Current Page Size */}
            <View style={{ gap: 6 }}>
              <TouchableOpacity
                style={[styles.primaryCta, { backgroundColor: colors.primary }]}
                onPress={handleCheckCurrentPage}
                disabled={analyzing}
                accessibilityRole="button"
              >
                {analyzing && !analyzingImageUrl ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Lucide.ScanSearch size={16} color="#FFFFFF" />
                    <Text style={styles.primaryCtaText}>
                      {t('shoppingHub.checkCurrentPage', { defaultValue: 'Check Current Page Size' })}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
              <Text style={[styles.creditNote, { color: colors.mutedFg }]}>
                {t('shoppingHub.creditNote', {
                  defaultValue: 'Uses 1 AI credit only when Gemini reads a size chart. Heuristic matches are free.',
                })}
              </Text>
            </View>

            {/* Detected Chart Images — ONLY genuine chart-keyword images */}
            {detectedImages.length > 0 ? (
              <View style={styles.chartPickerBlock}>
                <View style={styles.chartPickerHeader}>
                  <Lucide.Image size={14} color={colors.primary} />
                  <Text style={[styles.inputLabel, { color: colors.foreground, flex: 1 }]}>
                    {t('shoppingHub.tapChartImage', {
                      defaultValue: 'Tap a size chart image from this page',
                    })}
                  </Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chartThumbRow}
                >
                  {detectedImages.map((imgUrl) => {
                    const isBusyThis = analyzingImageUrl === imgUrl;
                    return (
                      <TouchableOpacity
                        key={imgUrl}
                        style={[
                          styles.chartThumbCard,
                          {
                            backgroundColor: colors.secondary,
                            borderColor: isBusyThis ? colors.primary : colors.border,
                          },
                        ]}
                        onPress={() => handleAnalyzeInPageImage(imgUrl)}
                        disabled={analyzing}
                        accessibilityRole="button"
                      >
                        <Image source={{ uri: imgUrl }} style={styles.chartThumbImg} contentFit="cover" />
                        {isBusyThis ? (
                          <View style={styles.thumbOverlay}>
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          </View>
                        ) : (
                          <View style={[styles.thumbBadge, { backgroundColor: colors.primary }]}>
                            <Text style={styles.thumbBadgeText}>
                              {t('shoppingHub.analyzeGarment', { defaultValue: 'Check' })}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {/* Error State */}
            {errorMsg ? (
              <View style={styles.errorBox}>
                <View style={[styles.errorRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <Lucide.AlertCircle size={16} color="#DC2626" />
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
                {isCreditError && onOpenPricing ? (
                  <TouchableOpacity
                    style={[styles.upgradeBtn, { backgroundColor: colors.primary }]}
                    onPress={onOpenPricing}
                  >
                    <Text style={styles.upgradeBtnText}>
                      {t('profile.upgradePlan', { defaultValue: 'Get More Credits' })}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* Result Card */}
            {result ? (
              <SizeResultCard
                result={result}
                fallbackStoreName={store.name}
                addingToCloset={addingToCloset}
                addedItem={addedItem}
                uploadingScreenshot={analyzing}
                onAddToCloset={handleAddToCloset}
                onUploadScreenshot={() => pickScreenshot('gallery')}
                onViewInCloset={(itemId) => onViewInCloset?.(itemId)}
              />
            ) : null}

            {/* Direct Screenshot Upload & Camera — all in one place */}
            <View style={styles.bottomActionsRow}>
              <TouchableOpacity
                style={[styles.scannerBtn, { borderColor: colors.border, backgroundColor: colors.secondary, flex: 1 }]}
                onPress={() => pickScreenshot('gallery')}
                disabled={analyzing}
                accessibilityRole="button"
              >
                <Lucide.Upload size={15} color={colors.primary} />
                <Text style={[styles.scannerBtnText, { color: colors.foreground }]} numberOfLines={1}>
                  {t('shoppingHub.chooseFromGallery', { defaultValue: 'Choose Photo' })}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.scannerBtn, { borderColor: colors.border, backgroundColor: colors.secondary, flex: 1 }]}
                onPress={() => pickScreenshot('camera')}
                disabled={analyzing}
                accessibilityRole="button"
              >
                <Lucide.Camera size={15} color={colors.primary} />
                <Text style={[styles.scannerBtnText, { color: colors.foreground }]} numberOfLines={1}>
                  {t('shoppingHub.takePhoto', { defaultValue: 'Take Photo' })}
                </Text>
              </TouchableOpacity>
            </View>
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
    maxHeight: '86%',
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
    gap: spacing.sm + 4,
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
    textAlign: 'center',
  },
  sizeHint: {
    fontFamily: fonts.body,
    fontSize: 10,
  },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs + 2,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.sm,
  },
  tipTitle: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
  },
  tipText: {
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 16,
  },
  editLink: {
    fontFamily: fonts.bodyBold,
    fontSize: 11,
    paddingHorizontal: 4,
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 46,
    borderRadius: radii.lg,
  },
  primaryCtaText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  creditNote: {
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 14,
    textAlign: 'center',
  },
  chartPickerBlock: {
    gap: 6,
  },
  chartPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inputLabel: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  chartThumbRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    paddingVertical: 2,
  },
  chartThumbCard: {
    width: 96,
    height: 116,
    borderRadius: radii.md,
    borderWidth: 1.5,
    overflow: 'hidden',
    position: 'relative',
  },
  chartThumbImg: {
    width: '100%',
    height: '100%',
    backgroundColor: '#FFFFFF',
  },
  thumbOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    right: 4,
    borderRadius: radii.sm,
    paddingVertical: 2,
    alignItems: 'center',
  },
  thumbBadgeText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 10,
  },
  errorBox: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.sm,
    gap: spacing.xs + 2,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  errorText: {
    flex: 1,
    color: '#991B1B',
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
    lineHeight: 16,
  },
  upgradeBtn: {
    height: 36,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upgradeBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs,
  },
  bottomActionsRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  scannerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: radii.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
  },
  scannerBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
});
