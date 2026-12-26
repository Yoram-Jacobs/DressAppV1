import { useEffect, useState, useMemo, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { labelForRole } from '@/lib/taxonomy';
import { cn } from '@/lib/utils';
import { ShareOutfitButton } from '@/components/stylist/ShareOutfitButton';
import { useAuth } from '@/lib/auth';
import OutfitAvatarViewer from '@/components/OutfitAvatarViewer';
import { HarmonyBadge } from '@/components/stylist/HarmonyBadge';
import {
  expandGroupSetPieces,
} from '@dressapp/api-client';
import { closetStore } from '@/lib/closetStore';
import { bestImageUrl, resolveMediaUrl } from '@/lib/itemImage';

const DressingRoom3D = lazy(() => import('@/components/DressingRoom3D'));
/**
 * Renders a single outfit recommendation. When recommendation items include
 * `closet_item_id`, we fetch and embed the item's image so the user sees
 * *proof* of the suggestion rather than just text.
 *
 * Image fetching is lazy and memoized per card instance to avoid hammering
 * the API when the chat thread re-renders.
 */
export function OutfitRecommendationCard({ rec, index, sessionId, onItemClick, onSave, draggable, onDragStart, occasion = null }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const items = useMemo(() => {
    const raw = (rec?.items || []).filter(Boolean);
    const localItems = (closetStore.getItemsSnapshot() || []).filter(Boolean);
    return expandGroupSetPieces(raw, localItems);
  }, [rec?.items]);
  const ids = items
    .map((it) => it?.closet_item_id || it?.id)
    .filter(Boolean);
  const [images, setImages] = useState({});
  // Map of closet_item_id → fetched item object (for color extraction)
  const [itemData, setItemData] = useState({});
  const [dressingRoomOpen, setDressingRoomOpen] = useState(false);
  const [liveEvaluation, setLiveEvaluation] = useState(null);

  const outfitItemsMap = useMemo(() => {
    const localItems = (closetStore.getItemsSnapshot() || []).filter(Boolean);
    const localMap = new Map(localItems.map(it => [it.id, it]));

    const map = {};
    items.forEach(it => {
      if (it && it.role) {
        const itId = it.closet_item_id || it.id;
        const itemObj = (itId ? itemData[itId] : null) || (itId ? localMap.get(itId) : null);
        const resolvedUrl = (itId ? images[itId] : null) || (itemObj ? bestImageUrl(itemObj) : null) || it.clean_image_url || it.reconstructed_image_url || it.image_url || it.url || null;
        const roleKey = it.role === 'mid_layer' ? 'mid_layer' : String(it.role).toLowerCase().trim();
        map[roleKey] = {
          ...(itemObj || {}),
          ...it,
          id: itId,
          closet_item_id: itId,
          group_id: itemObj?.group_id || it.group_id || null,
          group_name: itemObj?.group_name || it.group_name || null,
          is_group_set: Boolean(itemObj?.is_group_set || it.is_group_set),
          group_members: itemObj?.group_members || it.group_members || undefined,
          url: resolvedUrl,
          imageUrl: resolvedUrl,
          image_url: resolvedUrl,
          clean_image_url: resolvedUrl,
          role: it.role,
          placeholder: itemObj?.placeholder_data_url || it.placeholder_data_url || null,
          category: itemObj?.category || it.category || '',
          sub_category: itemObj?.sub_category || it.sub_category || '',
          item_type: itemObj?.item_type || it.item_type || '',
          dress_code: itemObj?.dress_code || it.dress_code || '',
          formality: itemObj?.formality || it.formality || '',
          name: itemObj?.name || itemObj?.title || it.name || it.title || it.description || ''
        };
      }
    });
    return map;
  }, [items, images, itemData]);

  useEffect(() => {
    let cancelled = false;
    const localItems = (closetStore.getItemsSnapshot() || []).filter(Boolean);
    const localMap = new Map(localItems.map(it => [it.id, it]));

    const fetchedImages = {};
    const fetchedData = {};
    const toFetch = [];

    for (const id of ids) {
      if (id in images) continue;
      const localItem = localMap.get(id);
      if (localItem) {
        fetchedImages[id] = bestImageUrl(localItem);
        fetchedData[id] = localItem;
      } else {
        toFetch.push(id);
      }
    }

    if (Object.keys(fetchedImages).length > 0 && !cancelled) {
      setImages((prev) => ({ ...prev, ...fetchedImages }));
      setItemData((prev) => ({ ...prev, ...fetchedData }));
    }

    if (toFetch.length === 0) return () => { };

    (async () => {
      const netImages = {};
      const netData = {};
      await Promise.all(
        toFetch.map(async (id) => {
          try {
            const item = await api.getItem(id);
            netImages[id] = bestImageUrl(item);
            netData[id] = item || null;
          } catch {
            netImages[id] = null;
            netData[id] = null;
          }
        }),
      );
      if (!cancelled) {
        setImages((prev) => ({ ...prev, ...netImages }));
        setItemData((prev) => ({ ...prev, ...netData }));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join('|')]);

  // Collect dominant colour of each item (colors[0] or color field)
  const outfitColors = useMemo(() => {
    return items
      .map((it) => {
        if (!it?.closet_item_id) return null;
        const data = itemData[it.closet_item_id];
        if (!data) return null;
        // WeightedTag: {name, pct} — take the first (highest-pct) entry
        const colorObj = Array.isArray(data.colors) && data.colors.length > 0
          ? data.colors[0]
          : null;
        const name = colorObj?.name || data.color || null;
        return name ? { name } : null;
      })
      .filter(Boolean);
  }, [items, itemData]);

  if (!rec) return null;

  return (
    <div
      className={cn(
        'relative overflow-hidden bg-white rounded-[12px] border border-border shadow-sm hover:shadow-md',
        draggable && 'cursor-grab select-none active:cursor-grabbing'
      )}
      data-testid={`outfit-recommendation-${index}`}
      draggable={draggable}
      onDragStart={onDragStart}
    >
      <div className="relative">
        <OutfitAvatarViewer
          shapeParams={user?.avatar_shape_params || {}}
          measurements={user?.body_measurements || user?.measurements}
          skinColor={user?.skin_tone}
          hair={user?.hair}
          sex={user?.gender || user?.sex || 'female'}
          outfitItemsMap={outfitItemsMap}
          onItemClick={onItemClick}
          occasion={occasion || rec?.occasion || rec?.prompt || 'daily'}
          initialEvaluation={rec?.aesthetic_evaluation || null}
          onEvaluationChange={setLiveEvaluation}
        />
      </div>
      <div className="p-5">
        <div className="text-[var(--primary-color)] font-extrabold text-sm leading-6 mb-[3px]">
          {t('stylist.outfitN', { n: index + 1 })}
        </div>
        <div className="font-display text-base font-semibold text-black">
          {rec.name}
        </div>
        {/* F1 — Colour Harmony Score Badge */}
        {outfitColors.length >= 2 && (
          <div className="mt-2">
            <HarmonyBadge colors={outfitColors} evaluation={liveEvaluation || rec?.aesthetic_evaluation || null} />
          </div>
        )}

        {/* Pieces in this Outfit — Thumbnails & Quick View */}
        {items.length > 0 && (
          <div className="mt-3">
            <div className="text-[12px] font-semibold text-muted-foreground mb-2 flex items-center justify-between">
              <span>{t('stylist.outfitPieces', { defaultValue: 'Outfit Pieces' })} ({items.length})</span>
              <span className="text-[10px] text-muted-foreground font-normal">{t('stylist.tapToInspect', { defaultValue: 'Tap to inspect' })}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {items.map((it, idx) => {
                const itId = it.closet_item_id || it.id;
                const itObj = itemData[itId];
                const itImg =
                  images[itId] ||
                  (itObj ? bestImageUrl(itObj) : null) ||
                  resolveMediaUrl(
                    it.clean_image_url ||
                      it.reconstructed_image_url ||
                      it.image_url ||
                      it.url ||
                      null
                  );
                const roleLabel = labelForRole(it.role, t, itObj || it);
                const itTitle =
                  itObj?.title ||
                  itObj?.name ||
                  it.name ||
                  it.title ||
                  it.description ||
                  roleLabel;
                const itSubtitle =
                  it.description && it.description !== itTitle ? it.description : null;
                return (
                  <button
                    key={`${it.role || 'piece'}-${itId || idx}-${idx}`}
                    type="button"
                    onClick={() => itId && onItemClick?.(itId)}
                    disabled={!itId}
                    className="w-full flex items-center gap-2.5 p-2 rounded-lg border border-border bg-card hover:bg-accent/10 hover:border-primary-brand/40 transition-all text-start group focus:outline-none focus:ring-1 focus:ring-primary-brand"
                    title={itTitle}
                  >
                    <div className="w-11 h-11 rounded-md overflow-hidden bg-secondary/20 shrink-0 border border-border/50 flex items-center justify-center">
                      {itImg ? (
                        <img src={itImg} alt={itTitle} className="w-full h-full object-contain group-hover:scale-105 transition-transform" />
                      ) : (
                        <span className="text-[10px] text-muted-foreground font-semibold">{it.role?.[0]?.toUpperCase()}</span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="block text-[10px] font-semibold text-primary-brand leading-tight uppercase">
                        {roleLabel}
                      </span>
                      <span className="block text-xs font-medium text-foreground leading-snug line-clamp-2">
                        {itTitle}
                      </span>
                      {it.is_group_set && it.group_name && (
                        <span className="block text-[10px] text-muted-foreground leading-tight truncate mt-0.5">
                          {it.group_name}
                        </span>
                      )}
                      {itSubtitle && (
                        <span className="block text-[11px] text-muted-foreground leading-tight truncate mt-0.5">
                          {itSubtitle}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {rec.designer_notes && (
          <div className="mt-2 text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
            <span className="font-semibold text-[var(--primary-color)]">
              {t('stylist.designerNote', { defaultValue: 'Designer Note:' })}
            </span>
            <span>
              {(() => {
                const clean = (s) => (s && typeof s === 'string')
                  ? s.replace(/^\s*(?:60[-/:]30[-/:]10|70[-/:]20[-/:]10|1:2(?:\s*Ratio)?|\d+[-/:]\d+[-/:]\d+)\s*[-—:]*\s*/i, '').trim()
                  : '';
                if (typeof rec.designer_notes === 'string') {
                  return clean(rec.designer_notes);
                }
                return [
                  clean(rec.designer_notes.color_harmony),
                  clean(rec.designer_notes.texture_balance),
                  clean(rec.designer_notes.silhouette),
                ].filter(Boolean).join(' • ');
              })()}
            </span>
          </div>
        )}
        {rec.why ? (
          <p className="relative mt-2.5 text-xs leading-[22px] text-[var(--text-color)] border-l-2 border-[var(--primary-color)] p-[15px] italic font-semibold rounded-lg bg-[var(--accent-beige)] tracking-[0.5px]">
            {rec.why}
          </p>
        ) : null}
        <div className="flex items-center justify-between mt-[15px] flex-wrap gap-2">
          <div className="flex items-center flex-wrap gap-2">
            {onSave ? (
              <Button
                size="sm"
                onClick={() => onSave(rec)}
                className="rounded-full text-xs font-semibold !bg-[var(--primary-color)] text-white !shadow-none px-[15px] py-[5px] transition-[background-color,transform] duration-150 ease-in-out hover:!bg-[var(--dark-color)] hover:-translate-y-px"
                data-testid={`outfit-recommendation-${index}-save-btn`}
              >
                {t('stylist.saveOutfit', { defaultValue: 'Save Outfit' })}
              </Button>
            ) : null}
            {items.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDressingRoomOpen(true)}
                className="rounded-full text-xs font-semibold bg-[#111315] hover:bg-[#1e2124] text-white border-[#111315] px-[14px] py-[5px] inline-flex items-center gap-1.5 transition-[background-color,transform] duration-150 ease-in-out hover:-translate-y-px"
                data-testid={`outfit-recommendation-${index}-3d-tryon-btn`}
              >
                <Sparkles className="!h-3.5 !w-3.5 text-sky-400" />
                <span>{t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}</span>
              </Button>
            )}
          </div>
          <ShareOutfitButton rec={rec} sessionId={sessionId} />
        </div>
      </div>
      {dressingRoomOpen && (
        <Suspense fallback={null}>
          <DressingRoom3D
            open={dressingRoomOpen}
            onOpenChange={setDressingRoomOpen}
            outfit={rec}
            outfitItems={outfitItemsMap}
            measurements={user?.body_measurements || user?.measurements}
            sex={user?.gender || user?.sex || 'female'}
            skinColor={user?.skin_tone}
            hair={user?.hair}
            shapeParams={user?.avatar_shape_params || {}}
            weather={rec?.weather || null}
            occasion={occasion || rec?.occasion || rec?.prompt || 'daily'}
            location={rec?.usage?.location || null}
            closetItems={closetStore.getItemsSnapshot() || []}
          />
        </Suspense>
      )}
    </div>
  );
}