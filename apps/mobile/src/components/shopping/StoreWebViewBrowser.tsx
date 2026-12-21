/**
 * apps/mobile/src/components/shopping/StoreWebViewBrowser.tsx
 *
 * Full-screen in-app retailer browser powered by react-native-webview.
 * Fixes from Xiaomi 17T Pro testing:
 *   - Uses a standard mobile Chrome/Safari User-Agent (no Android `; wv)` flag
 *     that causes SHEIN blank pages and breaks retailer login flows).
 *   - Blocks non-http(s) app-scheme redirects (shein://, intent://, etc.)
 *     so stores don't leave the WebView stuck on a blank page.
 *   - Detects blank/stalled/HTTP-error pages honestly and offers 1-tap
 *     "Open in External Browser" or "Upload Size Chart Screenshot".
 *   - Extracts BOTH HTML size-chart table text AND candidate size-chart
 *     <img> URLs (AliExpress renders size charts as images!) for 1-tap
 *     Gemini Vision matching without manual screenshots.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  I18nManager,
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
import * as Lucide from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { normalizeShoppingUrl } from '@dressapp/api-client';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, spacing } from '@mobile/theme/tokens';
import { ShoppingFloater } from './ShoppingFloater';
import {
  SizeAssistantSheet,
  type ExtractedDomChartData,
  type ShoppingStoreInfo,
} from './SizeAssistantSheet';

const MOBILE_USER_AGENT =
  Platform.OS === 'ios'
    ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    : 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Mobile Safari/537.36';

// Safe read-only DOM size-chart extractor: returns table text AND candidate chart <img> URLs.
const EXTRACT_SIZE_CHART_JS = `
(function() {
  try {
    var candidates = [];
    var selectors = [
      'table',
      '[class*="size-chart"]',
      '[class*="sizeChart"]',
      '[class*="size_chart"]',
      '[class*="size-guide"]',
      '[class*="sizeGuide"]',
      '[class*="sizeguide"]',
      '[id*="size-chart"]',
      '[id*="size-guide"]',
      '[role="table"]'
    ];
    var seen = new Set();
    for (var i = 0; i < selectors.length; i++) {
      var nodes = document.querySelectorAll(selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (!el || seen.has(el)) continue;
        var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
        if (rect && (rect.width === 0 || rect.height === 0)) continue;
        var txt = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
        if (txt.length >= 25 && /(size|chest|bust|waist|hip|shoulder|length|cm|in\\b|xs|xl)/i.test(txt)) {
          seen.add(el);
          candidates.push(txt.slice(0, 4000));
        }
        if (candidates.length >= 3) break;
      }
      if (candidates.length >= 3) break;
    }

    // Collect candidate size-chart image URLs (e.g. AliExpress / SHEIN description charts).
    var priorityImgs = [];
    var otherImgs = [];
    var seenSrc = new Set();
    var imgs = document.querySelectorAll('img');
    for (var k = 0; k < imgs.length; k++) {
      var img = imgs[k];
      var src = img.currentSrc || img.src || img.getAttribute('data-src') || '';
      if (!src || !/^https?:\\/\\//i.test(src)) continue;
      if (src.startsWith('data:')) continue;
      if (/\\.(svg|gif)(\\?|$)/i.test(src)) continue;
      if (seenSrc.has(src)) continue;

      var r = img.getBoundingClientRect ? img.getBoundingClientRect() : { width: 0, height: 0, top: 9999 };
      var w = img.naturalWidth || r.width || 0;
      var h = img.naturalHeight || r.height || 0;
      if (w < 180 || h < 100) continue;

      var meta = ((img.alt || '') + ' ' + (img.title || '') + ' ' + (img.className || '') + ' ' + src).toLowerCase();
      seenSrc.add(src);
      var isChartKeyword = /(size|chart|guide|measur|bust|waist|spec|table)/.test(meta);
      var inViewport = r.top >= -300 && r.top <= window.innerHeight + 300;
      if (isChartKeyword) {
        priorityImgs.push(src);
      } else if (inViewport || (w >= 450 && h >= 220)) {
        otherImgs.push({ src: src, score: (inViewport ? 1000 : 0) + (w >= 450 ? 200 : 0) + Math.min(h, 800) / 10 });
      }
    }
    otherImgs.sort(function(a, b) { return b.score - a.score; });
    var imageUrls = priorityImgs.concat(otherImgs.map(function(x) { return x.src; })).slice(0, 8);

    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'DRESSAPP_SIZE_CHART_DOM',
        url: window.location.href,
        pageTitle: document.title || '',
        text: candidates.join('\\n---\\n').slice(0, 10000),
        imageUrls: imageUrls
      }));
    }
  } catch (e) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'DRESSAPP_SIZE_CHART_DOM',
        url: '',
        pageTitle: '',
        text: '',
        imageUrls: []
      }));
    }
  }
})();
true;
`;

const CHECK_BLANK_PAGE_JS = `
(function() {
  try {
    var bodyText = (document.body && document.body.innerText ? document.body.innerText.trim() : '');
    var hasMedia = document.querySelectorAll('img, video, iframe, input, button').length > 0;
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        type: 'DRESSAPP_PAGE_HEALTH',
        isBlank: bodyText.length < 15 && !hasMedia,
        textLen: bodyText.length,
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
  onOpenScanner: (url: string, storeName: string) => void;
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
  onOpenScanner,
  onOpenMeasurements,
  onOpenPricing,
  onViewInCloset,
}: StoreWebViewBrowserProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const isRtl = I18nManager.isRTL;

  const webViewRef = useRef<WebView<{}>>(null);
  const domResolverRef = useRef<((data: ExtractedDomChartData) => void) | null>(null);
  const domTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blankCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  useEffect(() => {
    if (visible && store) {
      const start = normalizeShoppingUrl(initialUrl || store.url);
      setSourceUrl(start);
      setAddressText(start);
      setCurrentUrl(start);
      setLoadError(null);
      setBlankWarning(false);
      setLoading(true);
      setProgress(0);
      setSheetOpen(false);
    }
  }, [visible, store, initialUrl]);

  // Android hardware back navigates WebView history before closing modal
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
      if (domTimeoutRef.current) clearTimeout(domTimeoutRef.current);
      if (blankCheckTimerRef.current) clearTimeout(blankCheckTimerRef.current);
    };
  }, []);

  if (!store) return null;

  const handleNavStateChange = (nav: WebViewNavigation) => {
    setCanGoBack(Boolean(nav.canGoBack));
    setCanGoForward(Boolean(nav.canGoForward));
    if (nav.url && /^https?:\/\//i.test(nav.url)) {
      setCurrentUrl(nav.url);
      setAddressText(nav.url);
    }
  };

  const handleShouldStartLoad = (request: { url: string }) => {
    const url = request?.url || '';
    if (!url || url === 'about:blank') return true;
    // Block native app scheme hijacks (shein://, aliexpress://, intent://, market://)
    if (!/^https?:\/\//i.test(url)) {
      return false;
    }
    return true;
  };

  const handleAddressSubmit = () => {
    const clean = normalizeShoppingUrl(addressText);
    if (!clean) return;
    setLoadError(null);
    setBlankWarning(false);
    setSourceUrl(clean);
    setCurrentUrl(clean);
    setAddressText(clean);
  };

  const handleOpenExternal = () => {
    const target = normalizeShoppingUrl(currentUrl || store.url);
    if (target) {
      Linking.openURL(target).catch(() => {});
    }
  };

  const scheduleBlankCheck = () => {
    if (blankCheckTimerRef.current) clearTimeout(blankCheckTimerRef.current);
    blankCheckTimerRef.current = setTimeout(() => {
      try {
        webViewRef.current?.injectJavaScript(CHECK_BLANK_PAGE_JS);
      } catch {
        // ignore
      }
    }, 3500);
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg?.type === 'DRESSAPP_SIZE_CHART_DOM' && domResolverRef.current) {
        if (domTimeoutRef.current) clearTimeout(domTimeoutRef.current);
        const resolve = domResolverRef.current;
        domResolverRef.current = null;
        resolve({
          text: typeof msg.text === 'string' && msg.text.trim() ? msg.text.trim() : null,
          imageUrls: Array.isArray(msg.imageUrls)
            ? msg.imageUrls.filter((u: any) => typeof u === 'string' && /^https?:\/\//i.test(u))
            : [],
          pageTitle: typeof msg.pageTitle === 'string' ? msg.pageTitle : null,
        });
      } else if (msg?.type === 'DRESSAPP_PAGE_HEALTH') {
        setBlankWarning(Boolean(msg.isBlank));
      }
    } catch {
      // Ignore non-JSON messages from retailer scripts
    }
  };

  const requestDomChart = (): Promise<ExtractedDomChartData> => {
    return new Promise((resolve) => {
      const empty: ExtractedDomChartData = { text: null, imageUrls: [], pageTitle: null };
      if (!webViewRef.current) {
        resolve(empty);
        return;
      }
      if (domTimeoutRef.current) clearTimeout(domTimeoutRef.current);
      domResolverRef.current = resolve;
      domTimeoutRef.current = setTimeout(() => {
        if (domResolverRef.current) {
          const r = domResolverRef.current;
          domResolverRef.current = null;
          r(empty);
        }
      }, 1800);
      try {
        webViewRef.current.injectJavaScript(EXTRACT_SIZE_CHART_JS);
      } catch {
        domResolverRef.current = null;
        resolve(empty);
      }
    });
  };

  const BackIcon = isRtl ? Lucide.ArrowRight : Lucide.ArrowLeft;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
        {/* Top Browser Bar */}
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
              onPress={() => setSheetOpen(true)}
              style={[styles.assistantBtn, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Lucide.Sparkles size={14} color="#FFFFFF" />
              <Text style={styles.assistantBtnText} numberOfLines={1}>
                {t('shoppingHub.sizeGuide', { defaultValue: 'Size Assistant' })}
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

        {/* Progress Bar */}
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

        {/* Blank-Page / Sign-In Fallback Banner */}
        {blankWarning && !loadError ? (
          <View style={styles.blankBanner}>
            <Lucide.Info size={15} color="#92400E" />
            <Text style={styles.blankBannerText} numberOfLines={2}>
              {t('shoppingHub.blankPageBanner', {
                store: store.name,
                defaultValue: `${store.name} looks blank or blocked inside the embedded browser. Open in your phone browser or scan a screenshot.`,
              })}
            </Text>
            <TouchableOpacity style={styles.blankBannerBtn} onPress={handleOpenExternal}>
              <Text style={styles.blankBannerBtnText}>
                {t('shoppingHub.open', { defaultValue: 'Open' })}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* WebView or Fallback */}
        <View style={styles.webWrap}>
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
                    onPress={() => {
                      setLoadError(null);
                      setBlankWarning(false);
                      webViewRef.current?.reload();
                    }}
                    accessibilityRole="button"
                  >
                    <Lucide.RotateCw size={14} color={colors.foreground} />
                    <Text style={[styles.errorBtnOutlineText, { color: colors.foreground }]}>
                      {t('common.retry', { defaultValue: 'Retry' })}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.errorBtnOutline, { borderColor: colors.border }]}
                    onPress={() => {
                      onClose();
                      onOpenScanner(currentUrl || store.url, store.name);
                    }}
                    accessibilityRole="button"
                  >
                    <Lucide.Camera size={14} color={colors.primary} />
                    <Text style={[styles.errorBtnOutlineText, { color: colors.foreground }]}>
                      {t('shareTarget.uploadScreenshot', { defaultValue: 'Upload Size Chart Screenshot' })}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : (
            <WebView<{}>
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
                scheduleBlankCheck();
              }}
              onLoadProgress={({ nativeEvent }: { nativeEvent: { progress?: number } }) =>
                setProgress(nativeEvent.progress || 0)
              }
              onHttpError={({ nativeEvent }: { nativeEvent: { statusCode?: number; url?: string } }) => {
                const code = nativeEvent?.statusCode || 0;
                // Only show full fallback when main document returns hard block/error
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

          {/* Draggable Tape-Measure Floater (clears retailer Buy Now bar) */}
          <ShoppingFloater
            onPress={() => setSheetOpen(true)}
            bottomOffset={120}
            topOffset={12}
            storageKey="dressapp.shopping_fab_pos.browser"
          />
        </View>

        {/* Size Assistant Bottom Sheet */}
        <SizeAssistantSheet
          visible={sheetOpen}
          store={store}
          currentUrl={currentUrl}
          user={user}
          onClose={() => setSheetOpen(false)}
          onOpenScanner={(url, storeName) => {
            onClose();
            onOpenScanner(url, storeName);
          }}
          onOpenMeasurements={() => {
            onClose();
            onOpenMeasurements?.();
          }}
          onOpenPricing={() => {
            onClose();
            onOpenPricing?.();
          }}
          onViewInCloset={(itemId) => {
            onClose();
            onViewInCloset?.(itemId);
          }}
          requestDomChart={requestDomChart}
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
    paddingHorizontal: 10,
    borderRadius: radii.md,
    flexShrink: 0,
  },
  assistantBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 11.5,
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
    gap: 8,
    backgroundColor: '#FEF3C7',
    borderBottomWidth: 1,
    borderBottomColor: '#F59E0B',
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
  },
  blankBannerText: {
    flex: 1,
    color: '#78350F',
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 15,
  },
  blankBannerBtn: {
    backgroundColor: '#D97706',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.md,
  },
  blankBannerBtnText: {
    color: '#FFFFFF',
    fontFamily: fonts.bodyBold,
    fontSize: 11,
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
