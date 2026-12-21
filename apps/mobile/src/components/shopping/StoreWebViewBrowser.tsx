/**
 * apps/mobile/src/components/shopping/StoreWebViewBrowser.tsx
 *
 * Minimal, one-button in-app retailer browser powered by react-native-webview.
 * Tap "Find Size" in the top bar → DressApp silently locates & opens the
 * store's Size Guide across any shopping site, reads the chart, matches it
 * against the user's body measurements, and shows the single recommended size.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  I18nManager,
  Keyboard,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type { WebViewMessageEvent, WebViewNavigation } from 'react-native-webview';
import { captureRef } from 'react-native-view-shot';
import * as Lucide from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { normalizeShoppingUrl } from '@dressapp/api-client';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';
import {
  SizeAssistantSheet,
  type AutoSizeChartData,
  type AutoSizeStage,
  type ShoppingStoreInfo,
} from './SizeAssistantSheet';
import { buildAutoFindSizeChartScript } from './sizeChartExtractor';

const MOBILE_USER_AGENT =
  Platform.OS === 'ios'
    ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    : 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Mobile Safari/537.36';

const CHECK_BLANK_PAGE_JS = `
(function() {
  try {
    var bodyText = (document.body && document.body.innerText ? document.body.innerText.trim() : '');
    var hasMedia = document.querySelectorAll('img, video, iframe, input, button').length > 0;
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'DRESSAPP_PAGE_HEALTH',
        isBlank: bodyText.length < 15 && !hasMedia,
        url: window.location.href
      }));
    }
  } catch (e) {}
})();
true;
`;

interface StoreWebViewBrowserProps {
  visible: boolean;
  store: ShoppingStoreInfo | null;
  initialUrl?: string;
  user: any;
  onClose: () => void;
  onOpenMeasurements?: () => void;
  onOpenPricing?: () => void;
  onViewInCloset?: (itemId: string) => void;
}

export function StoreWebViewBrowser({
  visible,
  store,
  initialUrl,
  user,
  onClose,
  onOpenMeasurements,
  onOpenPricing,
  onViewInCloset,
}: StoreWebViewBrowserProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const isRtl = I18nManager.isRTL;

  const webViewRef = useRef<WebView<{}>>(null);
  const webWrapRef = useRef<React.ComponentRef<typeof View>>(null);
  const capturedSnapshotRef = useRef<string | null>(null);
  const lastUrlRef = useRef<string>('');
  const autoResolverRef = useRef<((data: AutoSizeChartData) => void) | null>(null);
  const autoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blankCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [webViewKey, setWebViewKey] = useState(0);
  const [sourceUrl, setSourceUrl] = useState(initialUrl || store?.url || '');
  const [addressText, setAddressText] = useState(initialUrl || store?.url || '');
  const [currentUrl, setCurrentUrl] = useState(initialUrl || store?.url || '');
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [blankWarning, setBlankWarning] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [liveStage, setLiveStage] = useState<AutoSizeStage>('locating');

  const preferredUnits: 'cm' | 'in' = user?.profile?.preferred_units === 'in' ? 'in' : 'cm';

  useEffect(() => {
    if (visible && store) {
      const start = normalizeShoppingUrl(initialUrl || store.url);
      lastUrlRef.current = start;
      setSourceUrl(start);
      setAddressText(start);
      setCurrentUrl(start);
      setLoadError(null);
      setBlankWarning(false);
      setLoading(true);
      setProgress(0);
      setSheetOpen(false);
      setWebViewKey((k) => k + 1);
    }
  }, [visible, store?.id, initialUrl]);

  useEffect(() => {
    if (!visible) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        scheduleBlankCheck(700);
      }
    });
    return () => sub.remove();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sheetOpen) {
        setSheetOpen(false);
        return true;
      }
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [visible, sheetOpen, canGoBack, onClose]);

  useEffect(() => {
    return () => {
      if (autoTimeoutRef.current) clearTimeout(autoTimeoutRef.current);
      if (blankCheckTimerRef.current) clearTimeout(blankCheckTimerRef.current);
    };
  }, []);

  if (!store) return null;

  const scheduleBlankCheck = (delayMs = 3500) => {
    if (blankCheckTimerRef.current) clearTimeout(blankCheckTimerRef.current);
    blankCheckTimerRef.current = setTimeout(() => {
      try {
        webViewRef.current?.injectJavaScript(CHECK_BLANK_PAGE_JS);
      } catch {
        // ignore
      }
    }, delayMs);
  };

  const remountCurrentUrl = (targetUrl?: string) => {
    const clean = normalizeShoppingUrl(targetUrl || lastUrlRef.current || store.url);
    lastUrlRef.current = clean;
    setSourceUrl(clean);
    setCurrentUrl(clean);
    setAddressText(clean);
    setLoadError(null);
    setBlankWarning(false);
    setLoading(true);
    setWebViewKey((k) => k + 1);
  };

  const handleNavStateChange = (nav: WebViewNavigation) => {
    setCanGoBack(Boolean(nav.canGoBack));
    setCanGoForward(Boolean(nav.canGoForward));
    if (nav.url && /^https?:\/\//i.test(nav.url)) {
      lastUrlRef.current = nav.url;
      setCurrentUrl(nav.url);
      setAddressText(nav.url);
    }
  };

  const handleShouldStartLoad = (request: { url: string }) => {
    const url = request?.url || '';
    if (!url || url === 'about:blank') return true;
    if (!/^https?:\/\//i.test(url)) return false;
    return true;
  };

  const handleAddressSubmit = () => {
    Keyboard.dismiss();
    const clean = normalizeShoppingUrl(addressText);
    if (!clean) return;
    setLoadError(null);
    setBlankWarning(false);
    if (clean === sourceUrl || clean === currentUrl) {
      webViewRef.current?.reload();
    } else {
      lastUrlRef.current = clean;
      setSourceUrl(clean);
      setCurrentUrl(clean);
      setAddressText(clean);
    }
  };

  const handleOpenExternal = () => {
    const target = normalizeShoppingUrl(currentUrl || lastUrlRef.current || store.url);
    if (target) {
      Linking.openURL(target).catch(() => {});
    }
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg?.type === 'DRESSAPP_SIZE_STATUS') {
        if (msg.stage === 'opening' || msg.stage === 'reading') {
          setLiveStage(msg.stage);
        }
      } else if (msg?.type === 'DRESSAPP_AUTO_SIZE_RESULT' && autoResolverRef.current) {
        if (autoTimeoutRef.current) clearTimeout(autoTimeoutRef.current);
        const resolve = autoResolverRef.current;
        autoResolverRef.current = null;
        resolve({
          found: Boolean(msg.found),
          autoOpened: Boolean(msg.autoOpened),
          triggerLabel: typeof msg.triggerLabel === 'string' ? msg.triggerLabel : '',
          text: typeof msg.text === 'string' && msg.text.trim() ? msg.text.trim() : null,
          imageUrls: Array.isArray(msg.imageUrls)
            ? msg.imageUrls.filter((u: any) => typeof u === 'string' && /^https?:\/\//i.test(u))
            : [],
          pageTitle: typeof msg.pageTitle === 'string' ? msg.pageTitle : null,
          productImage: typeof msg.productImage === 'string' && /^https?:\/\//i.test(msg.productImage)
            ? msg.productImage
            : null,
          garmentType: typeof msg.garmentType === 'string' && msg.garmentType ? msg.garmentType : null,
          price: typeof msg.price === 'string' && msg.price ? msg.price : null,
          currency: typeof msg.currency === 'string' && msg.currency ? msg.currency : null,
          url: typeof msg.url === 'string' ? msg.url : currentUrl,
        });
      } else if (msg?.type === 'DRESSAPP_PAGE_HEALTH') {
        setBlankWarning(Boolean(msg.isBlank && !loading));
      }
    } catch {
      // Ignore non-JSON messages from retailer scripts
    }
  };

  const captureViewportBase64 = async (): Promise<string | null> => {
    try {
      if (!webWrapRef.current) return null;
      const b64 = await captureRef(webWrapRef as any, {
        format: 'jpg',
        quality: 0.82,
        result: 'base64',
        handleGLSurfaceViewOnAndroid: true,
      });
      return typeof b64 === 'string' && b64.length > 100 ? b64 : null;
    } catch {
      return null;
    }
  };

  const handleFindSizePress = async () => {
    // Capture an unobstructed snapshot of the live WebView BEFORE opening the sheet
    // so Stage 3 pixel-vision fallback has a clean image of any open chart/modal.
    capturedSnapshotRef.current = await captureViewportBase64();
    setSheetOpen(true);
  };

  const runAutoFindChart = (): Promise<AutoSizeChartData> => {
    return new Promise((resolve) => {
      const empty: AutoSizeChartData = {
        found: false,
        autoOpened: false,
        text: null,
        imageUrls: [],
        pageTitle: null,
        productImage: null,
        garmentType: null,
        price: null,
        currency: null,
        url: currentUrl,
      };
      if (!webViewRef.current) {
        resolve(empty);
        return;
      }
      if (autoTimeoutRef.current) clearTimeout(autoTimeoutRef.current);
      autoResolverRef.current = resolve;
      // Allow up to 4.5s total so auto-clicking a Size Guide modal has time to render
      autoTimeoutRef.current = setTimeout(() => {
        if (autoResolverRef.current) {
          const r = autoResolverRef.current;
          autoResolverRef.current = null;
          r(empty);
        }
      }, 4500);
      try {
        webViewRef.current.injectJavaScript(buildAutoFindSizeChartScript(preferredUnits));
      } catch {
        autoResolverRef.current = null;
        resolve(empty);
      }
    });
  };

  const BackIcon = isRtl ? Lucide.ArrowRight : Lucide.ArrowLeft;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        {/* Top Browser Bar — ONE clean action: "Find Size" */}
        <View style={styles.topBar}>
          <View style={styles.topLeft}>
            <TouchableOpacity
              onPress={onClose}
              style={styles.hubBtn}
              accessibilityRole="button"
              accessibilityLabel={t('shoppingHub.hub', { defaultValue: 'Hub' })}
            >
              <BackIcon size={18} color="#E2E8F0" />
            </TouchableOpacity>
            <View style={[styles.storeBadge, { backgroundColor: store.color || '#0EA5E9' }]}>
              <Text style={styles.storeBadgeText}>
                {(store.logoText || store.name).slice(0, 2).toUpperCase()}
              </Text>
            </View>
            <Text style={styles.storeName} numberOfLines={1}>
              {store.name}
            </Text>
          </View>

          <View style={styles.topRight}>
            <TouchableOpacity
              onPress={handleOpenExternal}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={t('shoppingHub.openExternal', { defaultValue: 'Open in external browser' })}
            >
              <Lucide.ExternalLink size={17} color="#FBBF24" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleFindSizePress}
              style={[styles.assistantBtn, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Lucide.Sparkles size={14} color="#FFFFFF" />
              <Text style={styles.assistantBtnText} numberOfLines={1}>
                {t('shoppingHub.findMySize', { defaultValue: 'Find Size' })}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Address Bar & Controls */}
        <View style={styles.addressBar}>
          <TouchableOpacity
            onPress={() => webViewRef.current?.goBack()}
            disabled={!canGoBack}
            style={styles.navIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Lucide.ChevronLeft size={18} color={canGoBack ? '#E2E8F0' : '#475569'} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => webViewRef.current?.goForward()}
            disabled={!canGoForward}
            style={styles.navIconBtn}
            accessibilityRole="button"
            accessibilityLabel="Forward"
          >
            <Lucide.ChevronRight size={18} color={canGoForward ? '#E2E8F0' : '#475569'} />
          </TouchableOpacity>

          <View style={styles.urlFieldWrap}>
            <Lucide.Globe size={13} color="#94A3B8" />
            <TextInput
              style={styles.urlInput}
              value={addressText}
              onChangeText={setAddressText}
              onSubmitEditing={handleAddressSubmit}
              returnKeyType="go"
              autoCapitalize="none"
              autoCorrect={false}
              selectTextOnFocus
              placeholder={t('shoppingHub.addressBarPlaceholder', {
                defaultValue: 'Enter or paste product URL...',
              })}
              placeholderTextColor="#64748B"
            />
            <TouchableOpacity
              onPress={() => {
                Keyboard.dismiss();
                setLoadError(null);
                setBlankWarning(false);
                webViewRef.current?.reload();
              }}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={t('shoppingHub.reload', { defaultValue: 'Reload' })}
            >
              <Lucide.RotateCw size={13} color="#94A3B8" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={handleAddressSubmit}
            style={[styles.goBtn, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
          >
            <Text style={styles.goBtnText}>{t('shoppingHub.go', { defaultValue: 'Go' })}</Text>
          </TouchableOpacity>
        </View>

        {loading && progress > 0 && progress < 1 ? (
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${Math.round(progress * 100)}%`, backgroundColor: colors.primary },
              ]}
            />
          </View>
        ) : null}

        {blankWarning && !loadError ? (
          <View style={styles.blankBanner}>
            <Lucide.Info size={15} color="#92400E" />
            <Text style={styles.blankBannerText} numberOfLines={2}>
              {t('shoppingHub.blankPageBanner', {
                store: store.name,
                defaultValue: `${store.name} looks blank. Tap Reload or open in your phone browser.`,
              })}
            </Text>
            <TouchableOpacity style={styles.blankBannerBtn} onPress={() => remountCurrentUrl()}>
              <Text style={styles.blankBannerBtnText}>
                {t('shoppingHub.reload', { defaultValue: 'Reload' })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.blankBannerBtn, { backgroundColor: '#0F172A' }]} onPress={handleOpenExternal}>
              <Text style={styles.blankBannerBtnText}>
                {t('shoppingHub.open', { defaultValue: 'Open' })}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <View ref={webWrapRef} collapsable={false} style={styles.webWrap}>
          {loadError ? (
            <View style={[styles.errorCardWrap, { backgroundColor: colors.background }]}>
              <View style={[styles.errorCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Lucide.WifiOff size={32} color={colors.mutedFg} />
                <Text style={[styles.errorTitle, { color: colors.foreground }]}>
                  {t('shoppingHub.frameProtectedTitle', {
                    store: store.name,
                    defaultValue: `${store.name} could not load in-app`,
                  })}
                </Text>
                <Text style={[styles.errorBody, { color: colors.mutedFg }]}>{loadError}</Text>
                <View style={styles.errorActions}>
                  <TouchableOpacity
                    style={[styles.errorBtn, { backgroundColor: colors.primary }]}
                    onPress={handleOpenExternal}
                    accessibilityRole="button"
                  >
                    <Lucide.ExternalLink size={15} color="#FFFFFF" />
                    <Text style={styles.errorBtnText}>
                      {t('shoppingHub.openExternalBrowser', { defaultValue: 'Open in External Browser' })}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.errorBtnOutline, { borderColor: colors.border }]}
                    onPress={() => remountCurrentUrl()}
                    accessibilityRole="button"
                  >
                    <Lucide.RotateCw size={14} color={colors.foreground} />
                    <Text style={[styles.errorBtnOutlineText, { color: colors.foreground }]}>
                      {t('common.retry', { defaultValue: 'Retry' })}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : (
            <WebView<{}>
              key={webViewKey}
              ref={webViewRef}
              source={{ uri: sourceUrl }}
              userAgent={MOBILE_USER_AGENT}
              originWhitelist={['https://*', 'http://*']}
              onShouldStartLoadWithRequest={handleShouldStartLoad}
              style={styles.webview}
              javaScriptEnabled
              javaScriptCanOpenWindowsAutomatically={false}
              domStorageEnabled
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              mixedContentMode="compatibility"
              cacheEnabled
              allowsInlineMediaPlayback
              startInLoadingState
              setSupportMultipleWindows={false}
              allowsBackForwardNavigationGestures
              onNavigationStateChange={handleNavStateChange}
              onLoadStart={() => {
                setLoading(true);
                setBlankWarning(false);
              }}
              onLoadEnd={() => {
                setLoading(false);
                setProgress(1);
                scheduleBlankCheck(3000);
              }}
              onLoadProgress={({ nativeEvent }: { nativeEvent: { progress?: number } }) =>
                setProgress(nativeEvent.progress || 0)
              }
              onRenderProcessGone={() => remountCurrentUrl()}
              onContentProcessDidTerminate={() => remountCurrentUrl()}
              onHttpError={({ nativeEvent }: { nativeEvent: { statusCode?: number; url?: string } }) => {
                const code = nativeEvent?.statusCode || 0;
                if (code >= 400 && nativeEvent?.url && nativeEvent.url.split('?')[0] === currentUrl.split('?')[0]) {
                  if (code === 403 || code === 429 || code === 503) {
                    setBlankWarning(true);
                  }
                }
              }}
              onError={({ nativeEvent }: { nativeEvent: { description?: string } }) => {
                setLoading(false);
                setLoadError(
                  nativeEvent.description ||
                    t('shoppingHub.loadErrorFallback', {
                      defaultValue: 'This page blocked embedded viewing or lost connection.',
                    }),
                );
              }}
              onMessage={handleMessage}
              renderLoading={() => (
                <View style={styles.loadingOverlay}>
                  <ActivityIndicator size="large" color={colors.primary} />
                </View>
              )}
            />
          )}
        </View>

        <SizeAssistantSheet
          visible={sheetOpen}
          store={store}
          currentUrl={currentUrl}
          user={user}
          liveStage={liveStage}
          onStageChange={setLiveStage}
          onClose={() => setSheetOpen(false)}
          onOpenMeasurements={() => {
            setSheetOpen(false);
            onClose();
            onOpenMeasurements?.();
          }}
          onOpenPricing={() => {
            setSheetOpen(false);
            onClose();
            onOpenPricing?.();
          }}
          onViewInCloset={(itemId) => {
            setSheetOpen(false);
            onClose();
            onViewInCloset?.(itemId);
          }}
          runAutoFindChart={runAutoFindChart}
          getViewportSnapshot={() => capturedSnapshotRef.current}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    gap: spacing.xs,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  hubBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeBadge: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storeBadgeText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 9,
  },
  storeName: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
    flexShrink: 1,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  assistantBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    flexShrink: 0,
  },
  assistantBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 12,
  },
  addressBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 6,
    backgroundColor: '#1E293B',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  navIconBtn: {
    width: 28,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  urlFieldWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#0F172A',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 8,
    height: 32,
  },
  urlInput: {
    flex: 1,
    color: '#E2E8F0',
    fontFamily: fonts.body,
    fontSize: 11.5,
    paddingVertical: 0,
    textAlign: 'left',
  },
  goBtn: {
    height: 32,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
  },
  progressTrack: {
    height: 2,
    width: '100%',
    backgroundColor: '#1E293B',
  },
  progressFill: {
    height: 2,
  },
  blankBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#F59E0B',
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
  },
  blankBannerText: {
    flex: 1,
    color: '#78350F',
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 14,
  },
  blankBannerBtn: {
    backgroundColor: '#D97706',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.md,
  },
  blankBannerBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
  },
  webWrap: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    position: 'relative',
  },
  webview: {
    flex: 1,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  errorCardWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  errorCard: {
    width: '100%',
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  errorTitle: {
    fontFamily: fonts.displayBold,
    fontSize: fontSizes.md,
    textAlign: 'center',
  },
  errorBody: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    textAlign: 'center',
    lineHeight: 18,
  },
  errorActions: {
    width: '100%',
    gap: spacing.xs + 2,
    marginTop: spacing.xs,
  },
  errorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: radii.lg,
  },
  errorBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 1,
  },
  errorBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  errorBtnOutlineText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs + 1,
  },
});
