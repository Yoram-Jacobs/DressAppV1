import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatEmbedOutboundMessage,
  parseEmbedInboundMessage,
} from '@dressapp/api-client';
import i18n, { SUPPORTED_LANGUAGES, isRtl } from '@/lib/i18n';

const SUPPORTED_CODES = new Set(SUPPORTED_LANGUAGES.map((l) => l.code));

function normalizeEmbedLang(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let code = raw.split('-')[0].trim().toLowerCase();
  if (code === 'iw') code = 'he';
  return SUPPORTED_CODES.has(code) ? code : null;
}

function readQueryLang() {
  if (typeof window === 'undefined' || !window.location?.search) return null;
  try {
    return normalizeEmbedLang(new URLSearchParams(window.location.search).get('lang'));
  } catch {
    return null;
  }
}

function syncEmbedLanguage(rawLang) {
  const code = normalizeEmbedLang(rawLang) || readQueryLang();
  if (!code) return;
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('lang', code);
      document.documentElement.setAttribute('dir', isRtl(code) ? 'rtl' : 'ltr');
    }
    try {
      localStorage.setItem('dressapp.lang', code);
    } catch { /* ignore */ }
    const current = (i18n?.language || 'en').split('-')[0].toLowerCase();
    if (current !== code && typeof i18n?.changeLanguage === 'function') {
      i18n.changeLanguage(code);
    }
  } catch {
    // Ignore runtime i18n sync errors in non-browser test environments
  }
}

function readInitialChannelPayload(channel) {
  if (typeof window === 'undefined' || !channel?.globalKey) return null;
  const candidate = window[channel.globalKey];
  return candidate && typeof candidate === 'object' ? candidate : null;
}

/**
 * Shared React hook for Web embed pages (`/embed/3d-tryon` and `/embed/avatar-stage`)
 * receiving payloads over the unified DressApp WebView embed bridge.
 */
export function useEmbedBridgeReceiver(channel) {
  const [payload, setPayload] = useState(() => {
    const initial = readInitialChannelPayload(channel);
    syncEmbedLanguage(initial?.language);
    return initial;
  });
  const lastSerializedRef = useRef('');

  const applyPayload = useCallback((nextPayload) => {
    if (!nextPayload || typeof nextPayload !== 'object') return;
    syncEmbedLanguage(nextPayload.language);
    try {
      const serialized = JSON.stringify(nextPayload);
      if (serialized === lastSerializedRef.current) return;
      lastSerializedRef.current = serialized;
    } catch {
      // Proceed even if payload contains non-serializable fields
    }
    setPayload(nextPayload);
  }, []);

  useEffect(() => {
    const initial = readInitialChannelPayload(channel);
    if (initial) {
      applyPayload(initial);
    } else {
      syncEmbedLanguage(null);
    }

    const handleMessage = (event) => {
      const data = parseEmbedInboundMessage(event?.data);
      if (data && data.type === channel.messageType && data.payload) {
        applyPayload(data.payload);
      }
    };

    window.addEventListener('message', handleMessage);
    document.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      document.removeEventListener('message', handleMessage);
    };
  }, [channel, applyPayload]);

  const postToHost = useCallback((type, fields = {}) => {
    if (typeof window !== 'undefined' && window.ReactNativeWebView?.postMessage) {
      window.ReactNativeWebView.postMessage(formatEmbedOutboundMessage(type, fields));
    }
  }, []);

  return { payload, postToHost };
}
