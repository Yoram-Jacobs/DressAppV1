/**
 * apps/mobile/src/components/stylist/FittedAvatarStage.tsx
 *
 * Renders the web `/embed/avatar-stage` (`AvatarViewer` / `AvatarViewer2D` / `DynamicAvatar`)
 * inside a non-scrollable WebView container so Outfit Canvas and Virtual Try-On display the
 * exact user-customized 3D MBLab avatar + pixel-level anatomical garment draping (`FittedGarmentLayer`).
 * Falls back cleanly to `DynamicAvatarSvg` if WebView fails to load offline.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { useTheme } from '@mobile/theme';
import { DynamicAvatarSvg } from '@mobile/components/DynamicAvatarSvg';

const RAW_BACKEND_URL = process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://dressapp.co';
const WEB_BASE_URL =
  RAW_BACKEND_URL.replace(/\/+$/, '').replace(/\/api(?:\/v1)?$/i, '').replace(/\/+$/, '') ||
  'https://dressapp.co';
const EMBED_AVATAR_STAGE_URL = `${WEB_BASE_URL}/embed/avatar-stage`;

export interface FittedAvatarStageProps {
  height?: number;
  avatarMode?: 'photo' | 'mannequin';
  bodyPhotoUrl?: string | null;
  bgColor?: string;
  outfitItems: Record<string, any>;
  closetItems?: any[];
  measurements?: any;
  sex?: string;
  skinColor?: string;
  hair?: any;
  shapeParams?: Record<string, any>;
}

function hasRemoteImageUrl(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const candidates = [
    item.url,
    item.image_url,
    item.clean_image_url,
    item.cutout_url,
    item.reconstructed_image_url,
    item.reconstruct_image_url,
    item.segmented_image_url,
    item.original_image_url,
  ];
  return candidates.some(
    (u) => typeof u === 'string' && (u.startsWith('http://') || u.startsWith('https://') || u.startsWith('/'))
  );
}

function sanitizeOutfitItems(items: Record<string, any>): Record<string, any> {
  if (!items || typeof items !== 'object') return {};
  const cleaned: Record<string, any> = {};
  Object.entries(items).forEach(([slot, item]) => {
    if (!item || typeof item !== 'object') return;
    if (hasRemoteImageUrl(item)) {
      const {
        thumbnail_data_url: _t,
        placeholder_data_url: _p,
        image_data_url: _d,
        ...rest
      } = item;
      cleaned[slot] = rest;
    } else {
      cleaned[slot] = item;
    }
  });
  return cleaned;
}

export function FittedAvatarStage({
  height = 450,
  avatarMode = 'mannequin',
  bodyPhotoUrl = null,
  bgColor,
  outfitItems,
  closetItems,
  measurements,
  sex = 'female',
  skinColor,
  hair,
  shapeParams,
}: FittedAvatarStageProps): React.JSX.Element {
  const { colors } = useTheme();
  const webViewRef = useRef<WebView>(null);
  const autoRetryCountRef = useRef(0);

  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [webViewKey, setWebViewKey] = useState(0);

  const compactOutfitItems = useMemo(
    () => sanitizeOutfitItems(outfitItems),
    [outfitItems]
  );

  const compactClosetItems = useMemo(() => {
    if (!Array.isArray(closetItems) || closetItems.length === 0) return [];
    return closetItems.slice(0, 120).map((it: any) => {
      if (!it || typeof it !== 'object') return it;
      const {
        thumbnail_data_url: _t,
        placeholder_data_url: _p,
        image_data_url: _d,
        ...rest
      } = it;
      return rest;
    });
  }, [closetItems]);

  const serializedPayload = useMemo(() => {
    const payload: Record<string, any> = {
      outfitItems: compactOutfitItems,
      closetItems: compactClosetItems,
      measurements: measurements ?? {},
      sex: sex || 'female',
      skinColor,
      hair,
      shapeParams: shapeParams || {},
      bodyPhotoUrl: avatarMode === 'photo' ? bodyPhotoUrl || null : null,
      useBodyPhoto: avatarMode === 'photo' && Boolean(bodyPhotoUrl),
      bgColor: bgColor || 'transparent',
    };
    return JSON.stringify(payload)
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }, [
    compactOutfitItems,
    compactClosetItems,
    measurements,
    sex,
    skinColor,
    hair,
    shapeParams,
    avatarMode,
    bodyPhotoUrl,
    bgColor,
  ]);

  const injectedBeforeContentLoaded = useMemo(
    () => `window.__DRESSAPP_AVATAR_STAGE_PAYLOAD__ = ${serializedPayload}; true;`,
    [serializedPayload]
  );

  const postPayloadScript = useMemo(
    () =>
      `(function(){try{var p=${serializedPayload};window.__DRESSAPP_AVATAR_STAGE_PAYLOAD__=p;window.postMessage({type:'DRESSAPP_AVATAR_STAGE_PAYLOAD',payload:p},'*');}catch(e){}})();true;`,
    [serializedPayload]
  );

  useEffect(() => {
    if (!hasError && !isLoading) {
      webViewRef.current?.injectJavaScript(postPayloadScript);
    }
  }, [hasError, isLoading, postPayloadScript]);

  const handleLoadEnd = useCallback(() => {
    setIsLoading(false);
    webViewRef.current?.injectJavaScript(postPayloadScript);
  }, [postPayloadScript]);

  const handleError = useCallback((event: any) => {
    console.warn('[FittedAvatarStage] WebView error:', event?.nativeEvent?.description || event?.nativeEvent);
    setIsLoading(false);
    setHasError(true);
  }, []);

  const handleHttpError = useCallback((event: { nativeEvent: { statusCode: number } }) => {
    if (event.nativeEvent.statusCode >= 400) {
      console.warn('[FittedAvatarStage] WebView HTTP error:', event.nativeEvent.statusCode);
      setIsLoading(false);
      setHasError(true);
    }
  }, []);

  const handleRenderProcessGone = useCallback((event: any) => {
    console.warn('[FittedAvatarStage] WebView render process gone:', event?.nativeEvent);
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

  if (hasError) {
    return (
      <View
        pointerEvents="none"
        style={[
          styles.container,
          styles.fallbackCenter,
          { height, backgroundColor: bgColor || 'transparent' },
        ]}
      >
        <DynamicAvatarSvg
          height={measurements?.height || 170}
          shoulders={measurements?.shoulders || 40}
          chest={measurements?.chest || 90}
          waist={measurements?.waist || 72}
          hip={measurements?.hip || 96}
          armLength={measurements?.armLength || 60}
          inseam={measurements?.inseam || 78}
          gender={sex}
          skinColor={skinColor}
          width={Math.min(200, Math.round(height / 2.25))}
          showGuideLines={false}
          bodyPhotoUrl={avatarMode === 'photo' ? bodyPhotoUrl : null}
        />
      </View>
    );
  }

  return (
    <View
      pointerEvents="none"
      style={[
        styles.container,
        { height, backgroundColor: bgColor || 'transparent' },
      ]}
    >
      <WebView
        key={`avatar-stage-wv-${webViewKey}`}
        ref={webViewRef}
        source={{ uri: EMBED_AVATAR_STAGE_URL }}
        style={[styles.webView, { backgroundColor: bgColor || 'transparent' }]}
        scrollEnabled={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        mixedContentMode="compatibility"
        originWhitelist={['*']}
        injectedJavaScriptBeforeContentLoaded={injectedBeforeContentLoaded}
        onLoadEnd={handleLoadEnd}
        onError={handleError}
        onHttpError={handleHttpError}
        onRenderProcessGone={handleRenderProcessGone}
        onContentProcessDidTerminate={handleRenderProcessGone}
      />

      {isLoading && (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  fallbackCenter: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  webView: {
    flex: 1,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
