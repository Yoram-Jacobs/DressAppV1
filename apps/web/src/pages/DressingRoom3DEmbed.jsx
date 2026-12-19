import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { EMBED_CHANNELS } from '@dressapp/api-client';
import { useEmbedBridgeReceiver } from '@/lib/useEmbedBridgeReceiver';
import DressingRoom3D from '@/components/DressingRoom3D';

/**
 * Chromeless standalone 3D Dressing Room page for mobile WebView embedding (`/embed/3d-tryon`).
 * Receives outfit & avatar payload via the unified DressApp embed bridge and emits
 * `DRESSAPP_3D_CLOSE` / `DRESSAPP_3D_ITEM_CLICK` back to the host.
 */
export default function DressingRoom3DEmbed() {
  const { t } = useTranslation();
  const { payload, postToHost } = useEmbedBridgeReceiver(EMBED_CHANNELS.DRESSING_ROOM_3D);

  const handleOpenChange = useCallback(
    (isOpen) => {
      if (!isOpen) {
        postToHost('DRESSAPP_3D_CLOSE', { userInitiated: true });
      }
    },
    [postToHost]
  );

  const handleItemClick = useCallback(
    (item) => {
      postToHost('DRESSAPP_3D_ITEM_CLICK', { itemId: item?.id || null });
    },
    [postToHost]
  );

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
