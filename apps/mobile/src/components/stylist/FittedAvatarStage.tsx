/**
 * apps/mobile/src/components/stylist/FittedAvatarStage.tsx
 *
 * Renders the web `/embed/avatar-stage` (`AvatarViewer` / `AvatarViewer2D` / `DynamicAvatar`)
 * inside a non-scrollable WebView container so Outfit Canvas and Virtual Try-On display the
 * exact user-customized 3D MBLab avatar + pixel-level anatomical garment draping (`FittedGarmentLayer`).
 * Falls back cleanly to `DynamicAvatarSvg` if WebView fails to load offline.
 */

import React, { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import {
  EMBED_CHANNELS,
  compactEmbedClosetItems,
  compactEmbedOutfitItems,
} from '@dressapp/api-client';

import { useTheme } from '@mobile/theme';
import { DynamicAvatarSvg } from '@mobile/components/DynamicAvatarSvg';
import { useEmbedBridgeWebView } from '@mobile/hooks/useEmbedBridgeWebView';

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
  interactive?: boolean;
  redrawTick?: number;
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
  interactive = false,
  redrawTick = 0,
}: FittedAvatarStageProps): React.JSX.Element {
  const { colors } = useTheme();

  const compactOutfitItems = useMemo(
    () => compactEmbedOutfitItems(outfitItems),
    [outfitItems]
  );

  const compactClosetItems = useMemo(() => {
    const reqIds = new Set<string>();
    Object.values(outfitItems || {}).forEach((it: any) => {
      if (!it || typeof it !== 'object') return;
      if (it.group_id) reqIds.add(String(it.group_id));
      if (it.closet_item_id) reqIds.add(String(it.closet_item_id));
      if (it.id) reqIds.add(String(it.id));
    });
    return compactEmbedClosetItems(closetItems, 120, reqIds);
  }, [closetItems, outfitItems]);

  const payload = useMemo(
    () => ({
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
      interactive: Boolean(interactive),
      redrawTick,
    }),
    [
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
      interactive,
      redrawTick,
    ]
  );

  const {
    webViewRef,
    embedUrl,
    isLoading,
    hasError,
    webViewKey,
    injectedBeforeContentLoaded,
    handleLoadEnd,
    handleError,
    handleHttpError,
    handleRenderProcessGone,
  } = useEmbedBridgeWebView({
    channel: EMBED_CHANNELS.AVATAR_STAGE,
    payload,
    logTag: 'FittedAvatarStage',
  });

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
      <WebView<{}>
        key={`avatar-stage-wv-${webViewKey}`}
        ref={webViewRef}
        source={{ uri: embedUrl }}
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
