import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fontSizes, radii, spacing } from '@mobile/theme/tokens';

const RAW_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://dressapp.co';
const WEB_BASE_URL =
  RAW_BACKEND_URL.replace(/\/+$/, '').replace(/\/api(?:\/v1)?$/i, '').replace(/\/+$/, '') ||
  'https://dressapp.co';
const EMBED_3D_URL = `${WEB_BASE_URL}/embed/3d-tryon`;

export interface DressingRoom3DModalProps {
  visible: boolean;
  onClose: () => void;
  onFallback2D?: () => void;
  outfit: { id?: string; name?: string; description?: string; garments?: any[]; items?: any[] } | null;
  outfitItems: Record<string, any>;
  measurements?: any;
  sex?: string;
  skinColor?: string;
  hair?: any;
  shapeParams?: Record<string, any>;
  occasion?: string;
  closetItems?: any[];
  initialShowAvatar?: boolean;
  standaloneMode?: boolean;
  focusedSlot?: string;
  weather?: any;
  inline?: boolean;
}

/**
 * Full-screen 3D Try-On Modal powered by the web `/embed/3d-tryon` Three.js studio.
 * Only mounts the native Modal & WebView while `visible` is true to guarantee a fresh
 * Fabric Modal and Chromium renderer per open without stale hidden-dialog closes.
 */
export function DressingRoom3DModal(props: DressingRoom3DModalProps): React.JSX.Element | null {
  if (!props.visible) return null;
  return <DressingRoom3DModalContent {...props} />;
}

function DressingRoom3DModalContent(props: DressingRoom3DModalProps): React.JSX.Element {
  const {
    visible,
    onClose,
    onFallback2D,
    outfit,
    outfitItems,
    measurements,
    sex,
    skinColor,
    hair,
    shapeParams,
    occasion,
    closetItems,
    initialShowAvatar,
    standaloneMode,
    focusedSlot,
    weather,
    inline = false,
  } = props;

  const { t } = useTranslation();
  const { colors, fonts } = useTheme();
  const webViewRef = useRef<WebView>(null);
  const autoRetryCountRef = useRef(0);

  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [webViewKey, setWebViewKey] = useState(0);

  useEffect(() => {
    if (visible) {
      setIsLoading(true);
      setHasError(false);
    }
  }, [visible]);

  const compactClosetItems = useMemo(() => {
    if (!Array.isArray(closetItems) || closetItems.length === 0) return undefined;
    return closetItems.slice(0, 120).map((it: any) => {
      if (!it || typeof it !== 'object') return it;
      const {
        thumbnail_data_url,
        placeholder_data_url,
        image_data_url,
        ...rest
      } = it;
      return rest;
    });
  }, [closetItems]);

  const serializedPayload = useMemo(() => {
    const payload: Record<string, any> = {
      outfit: outfit ?? null,
      outfitItems: outfitItems ?? {},
      measurements: measurements ?? null,
      sex: sex || 'female',
      skinColor,
      hair,
      shapeParams: shapeParams || {},
    };
    if (!standaloneMode) {
      payload.occasion = occasion || 'daily';
      if (weather) payload.weather = weather;
    }
    if (compactClosetItems) payload.closetItems = compactClosetItems;
    if (typeof initialShowAvatar === 'boolean') payload.initialShowAvatar = initialShowAvatar;
    if (typeof standaloneMode === 'boolean') payload.standaloneMode = standaloneMode;
    if (focusedSlot) payload.focusedSlot = focusedSlot;
    return JSON.stringify(payload)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }, [outfit, outfitItems, measurements, sex, skinColor, hair, shapeParams, occasion, compactClosetItems, initialShowAvatar, standaloneMode, focusedSlot, weather]);

  const standaloneNoticeGuardScript = useMemo(() => {
    if (standaloneMode) {
      return `try{var sid='dressapp-standalone-hide-eval';if(!document.getElementById(sid)){var root=document.head||document.documentElement;if(root){var st=document.createElement('style');st.id=sid;st.textContent='[data-testid="outfit-aesthetic-badge"],[data-testid="outfit-aesthetic-notice"]{display:none !important;}';root.appendChild(st);}}}catch(e){}`;
    }
    return `try{var old=document.getElementById('dressapp-standalone-hide-eval');if(old&&old.parentNode){old.parentNode.removeChild(old);}}catch(e){}`;
  }, [standaloneMode]);

  const injectedBeforeContentLoaded = useMemo(
    () => `window.__DRESSAPP_3D_PAYLOAD__ = ${serializedPayload};${standaloneNoticeGuardScript} true;`,
    [serializedPayload, standaloneNoticeGuardScript]
  );

  const postPayloadScript = useMemo(
    () =>
      `(function(){try{var p=${serializedPayload};window.__DRESSAPP_3D_PAYLOAD__=p;window.postMessage({type:'DRESSAPP_3D_PAYLOAD',payload:p},'*');}catch(e){}${standaloneNoticeGuardScript}})();true;`,
    [serializedPayload, standaloneNoticeGuardScript]
  );

  useEffect(() => {
    if (visible && !hasError && !isLoading) {
      webViewRef.current?.injectJavaScript(postPayloadScript);
    }
  }, [visible, hasError, isLoading, postPayloadScript]);

  const handleLoadEnd = useCallback(() => {
    setIsLoading(false);
    webViewRef.current?.injectJavaScript(postPayloadScript);
  }, [postPayloadScript]);

  const handleError = useCallback((event: any) => {
    console.warn('[DressingRoom3DModal] WebView error:', event?.nativeEvent?.description || event?.nativeEvent);
    setIsLoading(false);
    setHasError(true);
  }, []);

  const handleHttpError = useCallback((event: { nativeEvent: { statusCode: number; description?: string } }) => {
    if (event.nativeEvent.statusCode >= 400) {
      console.warn(
        '[DressingRoom3DModal] WebView HTTP error:',
        event.nativeEvent.statusCode,
        event.nativeEvent.description
      );
      setIsLoading(false);
      setHasError(true);
    }
  }, []);

  const handleRenderProcessGone = useCallback((event: any) => {
    console.warn('[DressingRoom3DModal] WebView render process terminated:', event?.nativeEvent);
    if (autoRetryCountRef.current < 1) {
      autoRetryCountRef.current += 1;
      setHasError(false);
      setIsLoading(true);
      setWebViewKey((k) => k + 1);
    } else {
      setIsLoading(false);
      setHasError(true);
    }
  }, []);

  const handleRetry = useCallback(() => {
    autoRetryCountRef.current = 0;
    setHasError(false);
    setIsLoading(true);
    setWebViewKey((k) => k + 1);
  }, []);

  const handleFallback2D = useCallback(() => {
    onClose();
    onFallback2D?.();
  }, [onClose, onFallback2D]);

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const raw = event?.nativeEvent?.data;
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (data?.type === 'DRESSAPP_3D_CLOSE') {
          if (data?.userInitiated === true) {
            onClose();
          } else {
            console.warn('[DressingRoom3DModal] Ignored non-user-initiated DRESSAPP_3D_CLOSE message');
          }
        }
      } catch {
        // Ignore non-JSON postMessage traffic
      }
    },
    [onClose]
  );

  const studioContent = (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top', 'bottom']}
    >
        <View
          style={[
            styles.header,
            {
              backgroundColor: colors.card,
              borderBottomColor: colors.border,
            },
          ]}
        >
          <View style={styles.headerTitleWrap}>
            <View style={[styles.iconBadge, { backgroundColor: '#111315' }]}>
              <Lucide.Box size={16} color="#38BDF8" />
            </View>
            <Text
              style={[
                styles.headerTitle,
                { color: colors.foreground, fontFamily: fonts.bodyBold },
              ]}
              numberOfLines={1}
            >
              {standaloneMode
                ? t('dressingRoom.view3D', { defaultValue: '3D View' })
                : t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
            </Text>
          </View>

          <View style={styles.headerActions}>
            {onFallback2D && (
              <TouchableOpacity
                onPress={handleFallback2D}
                activeOpacity={0.8}
                style={[
                  styles.fallbackButton,
                  {
                    backgroundColor: colors.secondary,
                    borderColor: colors.border,
                  },
                ]}
                testID="dressing-room-3d-fallback-2d"
              >
                <Text
                  style={[
                    styles.fallbackButtonText,
                    { color: colors.foreground, fontFamily: fonts.bodySemiBold },
                  ]}
                >
                  {t('dressing_room_3d.fallback_2d', { defaultValue: '2D' })}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.75}
              style={[styles.closeButton, { backgroundColor: colors.muted }]}
              accessibilityLabel={t('common.close', { defaultValue: 'Close' })}
              testID="dressing-room-3d-close"
            >
              <Lucide.X size={18} color={colors.foreground} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.body}>
          {hasError ? (
            <View style={styles.errorContainer} testID="dressing-room-3d-error">
              <View style={[styles.errorIconWrap, { backgroundColor: `${colors.destructive}15` }]}>
                <Lucide.AlertTriangle size={28} color={colors.destructive} />
              </View>
              <Text
                style={[
                  styles.errorTitle,
                  { color: colors.foreground, fontFamily: fonts.bodyBold },
                ]}
              >
                {t('dressing_room_3d.errorTitle', { defaultValue: '3D Studio Unavailable' })}
              </Text>
              <Text
                style={[
                  styles.errorDesc,
                  { color: colors.mutedFg, fontFamily: fonts.body },
                ]}
              >
                {t('dressing_room_3d.errorDesc', {
                  defaultValue: 'Could not load the 3D studio right now. Please try again or switch to 2D.',
                })}
              </Text>

              <View style={styles.errorActions}>
                <TouchableOpacity
                  onPress={handleRetry}
                  activeOpacity={0.85}
                  style={[styles.primaryAction, { backgroundColor: colors.primary }]}
                  testID="dressing-room-3d-retry"
                >
                  <Lucide.RefreshCw size={15} color={colors.primaryFg} />
                  <Text
                    style={[
                      styles.primaryActionText,
                      { color: colors.primaryFg, fontFamily: fonts.bodySemiBold },
                    ]}
                  >
                    {t('common.retry', { defaultValue: 'Retry' })}
                  </Text>
                </TouchableOpacity>

                {onFallback2D && (
                  <TouchableOpacity
                    onPress={handleFallback2D}
                    activeOpacity={0.85}
                    style={[
                      styles.secondaryAction,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                    testID="dressing-room-3d-error-fallback-2d"
                  >
                    <Text
                      style={[
                        styles.secondaryActionText,
                        { color: colors.foreground, fontFamily: fonts.bodySemiBold },
                      ]}
                    >
                      {t('dressing_room_3d.fallback_2d_full', { defaultValue: 'Switch to 2D' })}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : (
            <>
              <WebView
                key={`dressing-room-3d-wv-${webViewKey}`}
                ref={webViewRef}
                source={{ uri: EMBED_3D_URL }}
                style={styles.webView}
                javaScriptEnabled={true}
                domStorageEnabled={true}
                allowsInlineMediaPlayback={true}
                mixedContentMode="compatibility"
                originWhitelist={['*']}
                injectedJavaScriptBeforeContentLoaded={injectedBeforeContentLoaded}
                onLoadEnd={handleLoadEnd}
                onMessage={handleMessage}
                onError={handleError}
                onHttpError={handleHttpError}
                onRenderProcessGone={handleRenderProcessGone}
                onContentProcessDidTerminate={handleRenderProcessGone}
              />

              {isLoading && (
                <View style={styles.loadingOverlay} pointerEvents="none">
                  <View
                    style={[
                      styles.loadingPill,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text
                      style={[
                        styles.loadingText,
                        { color: colors.foreground, fontFamily: fonts.bodyMedium },
                      ]}
                    >
                      {t('dressing_room_3d.loading', { defaultValue: 'Loading 3D dressing room...' })}
                    </Text>
                  </View>
                </View>
              )}
            </>
          )}
        </View>
      </SafeAreaView>
  );

  if (inline) {
    return studioContent;
  }

  return (
    <Modal
      visible={true}
      animationType="slide"
      hardwareAccelerated={true}
      statusBarTranslucent={true}
      onRequestClose={onClose}
    >
      {studioContent}
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2.5],
    flex: 1,
    paddingEnd: spacing[2],
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: fontSizes.md,
    flexShrink: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  fallbackButton: {
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1.5],
    borderRadius: radii.full,
    borderWidth: 1,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackButtonText: {
    fontSize: fontSizes.sm,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    position: 'relative',
  },
  webView: {
    flex: 1,
    backgroundColor: '#FAF7F2',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(250, 247, 242, 0.72)',
  },
  loadingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2.5],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2.5],
    borderRadius: radii.full,
    borderWidth: 1,
  },
  loadingText: {
    fontSize: fontSizes.sm,
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[6],
    gap: spacing[3],
  },
  errorIconWrap: {
    width: 56,
    height: 56,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[1],
  },
  errorTitle: {
    fontSize: fontSizes.lg,
    textAlign: 'center',
  },
  errorDesc: {
    fontSize: fontSizes.sm,
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 320,
  },
  errorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    marginTop: spacing[2],
  },
  primaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2.5],
    borderRadius: radii.full,
  },
  primaryActionText: {
    fontSize: fontSizes.sm,
  },
  secondaryAction: {
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2.5],
    borderRadius: radii.full,
    borderWidth: 1,
  },
  secondaryActionText: {
    fontSize: fontSizes.sm,
  },
});

export default DressingRoom3DModal;
