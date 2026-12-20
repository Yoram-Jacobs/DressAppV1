import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WebView, WebViewMessageEvent } from 'react-native-webview';
import { useTranslation } from 'react-i18next';
import {
  buildEmbedBootstrapScript,
  buildEmbedUpdateScript,
  parseEmbedInboundMessage,
  resolveEmbedUrl,
  serializeEmbedPayload,
} from '@dressapp/api-client';
import { isRtl } from '@mobile/lib/i18n';

export interface EmbedChannelDescriptor {
  readonly path: string;
  readonly globalKey: string;
  readonly messageType: string;
}

export interface UseEmbedBridgeWebViewOptions {
  channel: EmbedChannelDescriptor;
  payload: Record<string, any>;
  enabled?: boolean;
  onHostMessage?: (data: Record<string, any>) => void;
  maxAutoRetries?: number;
  logTag?: string;
}

function normalizeLang(raw?: string | null): string {
  const base = String(raw || 'en').split('-')[0].trim().toLowerCase();
  return base === 'iw' ? 'he' : base || 'en';
}

export function useEmbedBridgeWebView({
  channel,
  payload,
  enabled = true,
  onHostMessage,
  maxAutoRetries = 1,
  logTag = 'EmbedBridgeWebView',
}: UseEmbedBridgeWebViewOptions) {
  const { i18n } = useTranslation();
  const webViewRef = useRef<WebView<{}>>(null);
  const autoRetryCountRef = useRef(0);

  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [webViewKey, setWebViewKey] = useState(0);

  const activeLang = normalizeLang(payload?.language || i18n.language);

  const embedUrl = useMemo(() => {
    const base = resolveEmbedUrl(channel, process.env.EXPO_PUBLIC_BACKEND_URL);
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}lang=${encodeURIComponent(activeLang)}`;
  }, [channel, activeLang]);

  const effectivePayload = useMemo(
    () => (payload?.language ? payload : { ...payload, language: activeLang }),
    [payload, activeLang]
  );

  const serializedPayload = useMemo(
    () => serializeEmbedPayload(effectivePayload),
    [effectivePayload]
  );

  const langSyncPrefix = useMemo(() => {
    const langJson = JSON.stringify(activeLang);
    const dirJson = JSON.stringify(isRtl(activeLang) ? 'rtl' : 'ltr');
    return `try{localStorage.setItem('dressapp.lang',${langJson});document.documentElement.setAttribute('lang',${langJson});document.documentElement.setAttribute('dir',${dirJson});}catch(e){}`;
  }, [activeLang]);

  const injectedBeforeContentLoaded = useMemo(
    () => `${langSyncPrefix}${buildEmbedBootstrapScript(channel, serializedPayload)}`,
    [langSyncPrefix, channel, serializedPayload]
  );

  const postPayloadScript = useMemo(
    () => `${langSyncPrefix}${buildEmbedUpdateScript(channel, serializedPayload)}`,
    [langSyncPrefix, channel, serializedPayload]
  );

  useEffect(() => {
    if (enabled && !hasError && !isLoading) {
      webViewRef.current?.injectJavaScript(postPayloadScript);
    }
  }, [enabled, hasError, isLoading, postPayloadScript]);

  const handleLoadEnd = useCallback(() => {
    setIsLoading(false);
    webViewRef.current?.injectJavaScript(postPayloadScript);
  }, [postPayloadScript]);

  const handleError = useCallback(
    (event: any) => {
      console.warn(`[${logTag}] WebView error:`, event?.nativeEvent?.description || event?.nativeEvent);
      setIsLoading(false);
      setHasError(true);
    },
    [logTag]
  );

  const handleHttpError = useCallback(
    (event: { nativeEvent: { statusCode: number; description?: string } }) => {
      if (event.nativeEvent.statusCode >= 400) {
        console.warn(
          `[${logTag}] WebView HTTP error:`,
          event.nativeEvent.statusCode,
          event.nativeEvent.description
        );
        setIsLoading(false);
        setHasError(true);
      }
    },
    [logTag]
  );

  const handleRenderProcessGone = useCallback(
    (event: any) => {
      console.warn(`[${logTag}] WebView render process terminated:`, event?.nativeEvent);
      if (autoRetryCountRef.current < maxAutoRetries) {
        autoRetryCountRef.current += 1;
        setHasError(false);
        setIsLoading(true);
        setWebViewKey((k) => k + 1);
      } else {
        setIsLoading(false);
        setHasError(true);
      }
    },
    [logTag, maxAutoRetries]
  );

  const handleRetry = useCallback(() => {
    autoRetryCountRef.current = 0;
    setHasError(false);
    setIsLoading(true);
    setWebViewKey((k) => k + 1);
  }, []);

  const resetForOpen = useCallback(() => {
    setIsLoading(true);
    setHasError(false);
  }, []);

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      const data = parseEmbedInboundMessage(event?.nativeEvent?.data);
      if (data && onHostMessage) {
        onHostMessage(data);
      }
    },
    [onHostMessage]
  );

  return {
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
    handleRetry,
    handleMessage,
    resetForOpen,
  };
}
