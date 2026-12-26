import React, { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { EMBED_CHANNELS } from '@dressapp/api-client';
import { useEmbedBridgeReceiver } from '@/lib/useEmbedBridgeReceiver';
import AvatarViewer2D from '@/components/AvatarViewer2D';

/**
 * Chromeless dynamic 3D MBLab Avatar + anatomical garment draping stage for mobile WebView
 * embedding (`/embed/avatar-stage`). Receives avatar & outfit payload via the unified
 * DressApp embed bridge.
 */
export default function AvatarStageEmbed() {
  const { payload } = useEmbedBridgeReceiver(EMBED_CHANNELS.AVATAR_STAGE);

  const bgColor = payload?.bgColor || 'transparent';
  const redrawTick = payload?.redrawTick || 0;

  useEffect(() => {
    if (redrawTick > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('dressapp:redraw2d'));
    }
  }, [redrawTick]);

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
      <AvatarViewer2D
        shapeParams={payload.shapeParams || {}}
        measurements={payload.measurements || {}}
        sex={payload.sex || 'female'}
        skinColor={payload.skinColor}
        hair={payload.hair}
        outfitItems={payload.outfitItems || {}}
        bodyPhotoUrl={payload.bodyPhotoUrl || null}
        useBodyPhoto={Boolean(payload.useBodyPhoto)}
        closetItems={payload.closetItems || []}
        interactive={Boolean(payload.interactive)}
        enable3DTryOn={false}
        showAestheticNotice={false}
        redrawTick={redrawTick}
      />
    </div>
  );
}
