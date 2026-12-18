import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import AvatarViewer from '@/components/AvatarViewer';

function readInitialPayload() {
  if (typeof window === 'undefined') return null;
  const candidate = window.__DRESSAPP_AVATAR_STAGE_PAYLOAD__;
  return candidate && typeof candidate === 'object' ? candidate : null;
}

/**
 * Chromeless dynamic 3D MBLab Avatar + anatomical garment draping stage for mobile WebView
 * embedding (`/embed/avatar-stage`). Receives avatar & outfit payload via
 * `window.__DRESSAPP_AVATAR_STAGE_PAYLOAD__` or postMessage `{ type: 'DRESSAPP_AVATAR_STAGE_PAYLOAD', payload }`.
 */
export default function AvatarStageEmbed() {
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
      if (data && data.type === 'DRESSAPP_AVATAR_STAGE_PAYLOAD' && data.payload) {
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

  const bgColor = payload?.bgColor || 'transparent';

  if (!payload) {
    return (
      <div
        className="h-screen w-screen overflow-hidden flex items-center justify-center"
        style={{ backgroundColor: bgColor }}
        data-testid="avatar-stage-embed-loading"
      >
        <Loader2 className="w-6 h-6 animate-spin text-[#1F5C45]" />
      </div>
    );
  }

  return (
    <div
      className="h-screen w-screen overflow-hidden flex items-center justify-center"
      style={{ backgroundColor: bgColor }}
      data-testid="avatar-stage-embed"
    >
      <AvatarViewer
        shapeParams={payload.shapeParams || {}}
        measurements={payload.measurements || {}}
        sex={payload.sex || 'female'}
        skinColor={payload.skinColor}
        hair={payload.hair}
        outfitItems={payload.outfitItems || {}}
        bodyPhotoUrl={payload.bodyPhotoUrl || null}
        useBodyPhoto={Boolean(payload.useBodyPhoto)}
        closetItems={payload.closetItems || []}
        interactive={false}
        enable3DTryOn={false}
        showAestheticNotice={false}
      />
    </div>
  );
}
