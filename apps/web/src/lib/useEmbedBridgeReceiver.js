import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatEmbedOutboundMessage,
  parseEmbedInboundMessage,
} from '@dressapp/api-client';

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
  const [payload, setPayload] = useState(() => readInitialChannelPayload(channel));
  const lastSerializedRef = useRef('');

  const applyPayload = useCallback((nextPayload) => {
    if (!nextPayload || typeof nextPayload !== 'object') return;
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
