import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import DressingRoom3D from '@/components/DressingRoom3D';

function readInitialPayload() {
  if (typeof window === 'undefined') return null;
  const candidate = window.__DRESSAPP_3D_PAYLOAD__;
  return candidate && typeof candidate === 'object' ? candidate : null;
}

/**
 * Chromeless standalone 3D Dressing Room page for mobile WebView embedding (`/embed/3d-tryon`).
 * Receives outfit & avatar payload via `window.__DRESSAPP_3D_PAYLOAD__` or postMessage
 * `{ type: 'DRESSAPP_3D_PAYLOAD', payload }` and emits `DRESSAPP_3D_CLOSE` when closed.
 */
export default function DressingRoom3DEmbed() {
  const { t } = useTranslation();
  const [payload, setPayload] = useState(readInitialPayload);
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
    const initial = readInitialPayload();
    if (initial) {
      applyPayload(initial);
    }

    const handleMessage = (event) => {
      let data = event?.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (data && data.type === 'DRESSAPP_3D_PAYLOAD' && data.payload) {
        applyPayload(data.payload);
      }
    };

    window.addEventListener('message', handleMessage);
    document.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      document.removeEventListener('message', handleMessage);
    };
  }, [applyPayload]);

  const handleOpenChange = useCallback((isOpen) => {
    if (!isOpen && typeof window !== 'undefined') {
      window.ReactNativeWebView?.postMessage(
        JSON.stringify({ type: 'DRESSAPP_3D_CLOSE', userInitiated: true })
      );
    }
  }, []);

  const handleItemClick = useCallback((item) => {
    if (typeof window !== 'undefined') {
      window.ReactNativeWebView?.postMessage(
        JSON.stringify({ type: 'DRESSAPP_3D_ITEM_CLICK', itemId: item?.id || null })
      );
    }
  }, []);

  if (!payload) {
    return (
      <div
        className="min-h-screen w-full flex flex-col items-center justify-center bg-[#FAF7F2] text-[#1C2024] gap-3 px-4"
        data-testid="dressing-room-3d-embed-loading"
      >
        <Loader2 className="w-7 h-7 animate-spin text-[#1F5C45]" />
        <p className="text-xs font-medium text-[#6B7280] text-center">
          {t('dressing_room_3d.loading', { defaultValue: 'Loading 3D dressing room...' })}
        </p>
      </div>
    );
  }

  const outfitItemCount = Object.values(payload.outfitItems || {}).filter(Boolean).length;
  const resolvedStandaloneMode =
    typeof payload.standaloneMode === 'boolean'
      ? payload.standaloneMode
      : !payload.outfit && outfitItemCount <= 1;
  const resolvedInitialShowAvatar =
    typeof payload.initialShowAvatar === 'boolean'
      ? payload.initialShowAvatar
      : !resolvedStandaloneMode;

  return (
    <div className="min-h-screen w-full bg-[#FAF7F2]" data-testid="dressing-room-3d-embed">
      <DressingRoom3D
        open={true}
        embedded={true}
        onOpenChange={handleOpenChange}
        onItemClick={handleItemClick}
        outfit={payload.outfit || null}
        outfitItems={payload.outfitItems || {}}
        measurements={payload.measurements}
        sex={payload.sex || 'female'}
        skinColor={payload.skinColor}
        hair={payload.hair}
        shapeParams={payload.shapeParams || {}}
        occasion={resolvedStandaloneMode ? undefined : (payload.occasion || 'daily')}
        closetItems={payload.closetItems || []}
        initialShowAvatar={resolvedInitialShowAvatar}
        standaloneMode={resolvedStandaloneMode}
        focusedSlot={payload.focusedSlot}
        weather={resolvedStandaloneMode ? null : payload.weather}
      />
    </div>
  );
}
