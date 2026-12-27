/**
 * OutfitCanvas — Phase R Stylist Power-Up
 *
 * Renders the structured outfit response returned by
 * `POST /api/v1/stylist/compose-outfit`. Two display modes:
 *
 *   - `compact`: a single chat-bubble-friendly card with a horizontal
 *     row of selected slots and a "View full outfit" CTA. Used inline
 *     in Stylist.jsx message stream.
 *
 *   - `full`:    head-to-toe canvas with rejected panel, marketplace
 *     strip, and optional pro card. Used inside the modal that opens
 *     when the user taps the CTA, or on the dedicated /stylist/compose
 *     route.
 *
 * Designed to be model-agnostic — the UI consumes a stable schema so
 * upgrading the backend model requires zero frontend changes.
 */
import { useMemo, useState, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Sparkles, AlertTriangle, ShoppingBag, UserRound, X, ImageOff, Share2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import ShareOutfitModal from '@/components/stylist/ShareOutfitModal';
import HarmonyBadge from '@/components/stylist/HarmonyBadge';
import OutfitAvatarViewer from '@/components/OutfitAvatarViewer';
import { useAuth } from '@/lib/auth';
import { closetStore } from '@/lib/closetStore';
import { bestImageUrl } from '@/lib/itemImage';
import { labelForRole } from '@/lib/taxonomy';

import { useTranslation } from 'react-i18next';

const DressingRoom3D = lazy(() => import('@/components/DressingRoom3D'));

function buildCanvasOutfitItemsMap(slots, candidatesById) {
  const localItems = (closetStore.getItemsSnapshot() || []).filter(Boolean);
  const localMap = new Map(localItems.map((it) => [it.id, it]));
  const map = {};
  (slots || []).forEach((slot) => {
    if (!slot || slot.is_gap || !slot.candidate_id || !slot.role) return;
    const cand = candidatesById[slot.candidate_id];
    if (!cand) return;
    const closetId = cand.closet_item_id || null;
    const localItem = closetId ? localMap.get(closetId) : null;
    const resolvedUrl = cand.image_data_url || (localItem ? bestImageUrl(localItem) : null);
    if (!resolvedUrl) return;
    const roleKey = String(slot.role).toLowerCase().trim();
    map[roleKey] = {
      id: closetId || cand.candidate_id,
      closet_item_id: closetId,
      url: resolvedUrl,
      imageUrl: resolvedUrl,
      image_url: resolvedUrl,
      clean_image_url: resolvedUrl,
      role: slot.role,
      category: localItem?.category || cand.category || '',
      sub_category: localItem?.sub_category || cand.sub_category || '',
      item_type: localItem?.item_type || cand.item_type || '',
      color: localItem?.color || cand.color || '',
      pattern: localItem?.pattern || cand.pattern || '',
      name: localItem?.title || localItem?.name || cand.title || slot.role,
      title: localItem?.title || cand.title || '',
      caption: localItem?.caption || cand.caption || '',
      fit: localItem?.fit || cand.fit || '',
      dress_code: localItem?.dress_code || cand.dress_code || '',
      garment_anatomy: localItem?.garment_anatomy || cand.garment_anatomy || null,
      rawItem: localItem || null,
    };
  });
  return map;
}

const REJECT_LABELS = {
  duplicate: 'Near-duplicate',
  wrong_category: 'Wrong category',
  color_clash: 'Color clash',
  wrong_formality: 'Off formality',
  wrong_season: 'Wrong season',
  off_brief: 'Off brief',
  low_quality: 'Image too low quality',
};

function formatPrice(cents, currency) {
  if (cents == null) return null;
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'ILS' ? '₪' : (currency || '');
  return `${symbol}${(cents / 100).toFixed(0)}`;
}

function CandidateImage({ src, alt, className }) {
  if (!src) {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-secondary text-text-brand',
          className,
        )}
      >
        <ImageOff className="h-5 w-5" />
      </div>
    );
  }
  return <img src={src} alt={alt || ''} loading="lazy" decoding="async" className={cn('object-cover', className)} />;
}

function SlotCard({ slot, candidate, onOpen }) {
  const { t } = useTranslation();

  const label = labelForRole(slot.role, t, candidate) || slot.role;
  const empty = slot.is_gap || !candidate;
  const clickable = typeof onOpen === 'function';
  return (
    <button
      type="button"
      onClick={clickable ? onOpen : undefined}
      disabled={!clickable}
      data-testid={`outfit-slot-${slot.role}`}
      className={cn(
        'group relative flex flex-col items-center gap-1 rounded-[12px] p-2',
        'border border-border bg-accent-beige',
        clickable ? 'cursor-pointer hover:border-primary-brand' : 'cursor-default',
        'transition-colors min-w-[96px] w-[96px] sm:w-[120px]',
      )}
    >
      <div
        className={cn(
          'relative w-full aspect-[3/4] rounded-[12px] overflow-hidden',
          empty ? 'border border-border bg-primary-shadow' : '',
        )}
      >
        {empty ? (
          <div className="flex h-full w-full items-center justify-center text-xs text-text-brand text-center px-1">
            <span className="opacity-70">{label}</span>
          </div>
        ) : (
          <CandidateImage src={candidate.image_data_url} alt={candidate.title || label} className="h-full w-full" />
        )}
        {!empty && candidate.source === 'closet' && (
          <Badge variant="secondary" className="absolute top-1 start-1 text-[10px] px-1 py-0">{t('common.closet', { defaultValue: 'closet' })}</Badge>
        )}
        {empty && (
          <Badge variant="outline" className="absolute top-1 start-1 text-[9px] pt-0 px-2 bg-amber-900 text-white">{t('common.gap', { defaultValue: 'gap' })}</Badge>
        )}
      </div>
      <div className="text-[10px] font-semibold text-primary-brand text-center truncate w-full">{label}</div>
      {!empty && candidate.title && (
        <div className="text-[12px] line-clamp-2 text-dark-brand font-bold text-center">{candidate.title}</div>
      )}
    </button>
  );
}

function RejectedRow({ reject, candidate }) {
  const { t } = useTranslation();

  if (!candidate) return null;
  const reasonLabel = t(`components.outfitCanvas.reject_reasons.${reject.reason}`, {
    defaultValue: REJECT_LABELS[reject.reason] || reject.reason,
  });

  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-card/60 p-2" data-testid="outfit-rejected-row">
      <CandidateImage src={candidate.image_data_url} alt={candidate.title || ''} className="h-12 w-12 rounded-md flex-shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium truncate">{candidate.title || t('components.outfitCanvas.garment', { defaultValue: 'Garment' })}</div>
        <div className="text-[11px] text-text-brand">
          <span className="text-amber-600 dark:text-amber-400">{reasonLabel}</span>
          {reject.detail && ` — ${reject.detail}`}
        </div>
      </div>
    </div>
  );
}

function MarketplaceCard({ s }) {
  const { t } = useTranslation();

  return (
    <Link
      to={`/marketplace/${s.listing_id}`}
      className="block rounded-xl border border-border bg-card hover:border-[hsl(var(--accent))]/60 transition-colors min-w-[160px] w-[160px]"
      data-testid="outfit-marketplace-card"
    >
      <CandidateImage src={s.image_url} alt={s.title} className="w-full aspect-square rounded-t-xl" />
      <div className="p-2">
        <div className="text-xs font-medium line-clamp-2 leading-tight">{s.title}</div>
        <div className="mt-1 flex items-center justify-between">
          <span className="text-xs text-foreground/70">{formatPrice(s.price_cents, s.currency) || '—'}</span>
          {s.fills_slot && (
            <Badge variant="outline" className="text-[10px] px-1 py-0">{labelForRole(s.fills_slot, t) || s.fills_slot}</Badge>
          )}
        </div>
      </div>
    </Link>
  );
}

function ProfessionalCard({ pro }) {
  const { t } = useTranslation();

  return (
    <div
      className="rounded-xl border border-[hsl(var(--accent))]/40 bg-[hsl(var(--accent))]/5 p-3 flex gap-3"
      data-testid="outfit-pro-card"
    >
      <div className="h-12 w-12 rounded-full overflow-hidden bg-secondary flex-shrink-0">
        {pro.avatar_url ? (
          <img src={pro.avatar_url} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center"><UserRound className="h-6 w-6 text-text-brand" /></div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold truncate">{pro.display_name}</div>
        <div className="text-xs text-text-brand">
          {[pro.profession, pro.location].filter(Boolean).join(' · ') || t('components.outfitCanvas.fashion_pro', { defaultValue: 'Fashion pro' })}
        </div>
        <div className="text-xs mt-1 text-foreground/80">{pro.why_suggested}</div>
        <Link
          to={`/experts/${pro.professional_id}`}
          className="text-xs font-medium text-[hsl(var(--accent))] hover:underline mt-1 inline-block"
        >
          {t('components.outfitCanvas.view_profile', { defaultValue: 'View profile →' })}
        </Link>
      </div>
    </div>
  );
}

/** Compact in-chat preview. Tap to open the full canvas modal. */
export function OutfitCanvasPreview({ canvas, onExpand }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [dressingRoomOpen, setDressingRoomOpen] = useState(false);

  const candidatesById = useMemo(() => {
    const map = {};
    (canvas.candidates || []).forEach((c) => { map[c.candidate_id] = c; });
    return map;
  }, [canvas.candidates]);

  const slots = useMemo(() => canvas.slots || [], [canvas.slots]);
  const filled = slots.filter((s) => !s.is_gap).length;
  const gaps = slots.length - filled;
  const market = canvas.marketplace_suggestions || [];

  const outfitItemsMap = useMemo(
    () => buildCanvasOutfitItemsMap(slots, candidatesById),
    [slots, candidatesById],
  );
  const tryOnItemsCount = Object.keys(outfitItemsMap).length;
  const tryOnOutfit = useMemo(
    () => ({
      name: canvas.summary || canvas.brief || t('components.outfitCanvas.your_outfit', { defaultValue: 'Your outfit' }),
      items: Object.values(outfitItemsMap),
    }),
    [canvas.summary, canvas.brief, outfitItemsMap, t],
  );

  const outfitColors = useMemo(() => {
    return (canvas.slots || [])
      .map((slot) => {
        if (slot.is_gap || !slot.candidate_id) return null;
        const cand = candidatesById[slot.candidate_id];
        if (!cand) return null;
        const name = cand.color || cand.color_name || (Array.isArray(cand.colors) && cand.colors[0]?.name) || null;
        return name ? { name } : null;
      })
      .filter(Boolean);
  }, [canvas.slots, candidatesById]);

  return (
    <div className="rounded-[12px] border border-border bg-white p-3 space-y-2" data-testid="outfit-canvas-preview">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 text-primary-brand shrink-0" />
          <span className="text-[12px] font-bold truncate">
            {canvas.summary || t('components.outfitCanvas.your_outfit', { defaultValue: 'Your outfit' })}
          </span>
        </div>
        {outfitColors.length >= 2 && (
          <div className="shrink-0">
            <HarmonyBadge colors={outfitColors} evaluation={canvas?.aesthetic_evaluation || null} />
          </div>
        )}
      </div>
      {tryOnItemsCount > 0 && (
        <div className="w-full rounded-[12px] overflow-hidden bg-[#f8f6f2] border border-border/60 flex justify-center">
          <div className="w-full max-w-[240px]">
            <OutfitAvatarViewer
              shapeParams={user?.avatar_shape_params || {}}
              measurements={user?.body_measurements || user?.measurements}
              skinColor={user?.skin_tone}
              hair={user?.hair}
              sex={user?.gender || user?.sex || 'female'}
              outfitItemsMap={outfitItemsMap}
              initialEvaluation={canvas?.aesthetic_evaluation || null}
            />
          </div>
        </div>
      )}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" data-testid="outfit-slot-strip">
        {slots.map((slot, i) => (
          <SlotCard
            key={slot.role + i}
            slot={slot}
            candidate={slot.candidate_id ? candidatesById[slot.candidate_id] : null}
            onOpen={onExpand}
          />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 pt-1 flex-wrap sm:flex-nowrap">
        <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-text-brand">
          <span>{t('components.outfitCanvas.selected_count', { count: filled, defaultValue: `${filled} selected` })}</span>
          {gaps > 0 && (
            <>
              <span className="opacity-40 select-none">·</span>
              <span className="text-amber-600 dark:text-amber-400">
                {t('components.outfitCanvas.gaps_count', { count: gaps, defaultValue: gaps === 1 ? '1 gap' : `${gaps} gaps` })}
              </span>
            </>
          )}
          {market.length > 0 && (
            <>
              <span className="opacity-40 select-none">·</span>
              <span>
                {t('components.outfitCanvas.marketplace_matches', { count: market.length, defaultValue: market.length === 1 ? '1 marketplace match' : `${market.length} marketplace matches` })}
              </span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {tryOnItemsCount > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDressingRoomOpen(true)}
              className="rounded-full text-xs font-semibold bg-[#111315] hover:bg-[#1e2124] text-white border-[#111315] px-3 inline-flex items-center gap-1.5"
              data-testid="outfit-canvas-preview-3d-tryon-btn"
            >
              <Sparkles className="!h-3.5 !w-3.5 text-sky-400" />
              <span>{t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}</span>
            </Button>
          )}
          <Button onClick={onExpand} size="sm" data-testid="outfit-canvas-expand-btn">
            {t('components.outfitCanvas.view_full_outfit', { defaultValue: 'View full outfit' })}
          </Button>
        </div>
      </div>
      {dressingRoomOpen && (
        <Suspense fallback={null}>
          <DressingRoom3D
            open={dressingRoomOpen}
            onOpenChange={setDressingRoomOpen}
            outfit={tryOnOutfit}
            outfitItems={outfitItemsMap}
            measurements={user?.body_measurements || user?.measurements}
            sex={user?.gender || user?.sex || 'female'}
            skinColor={user?.skin_tone}
            hair={user?.hair}
            shapeParams={user?.avatar_shape_params || {}}
            closetItems={closetStore.getItemsSnapshot() || []}
          />
        </Suspense>
      )}
    </div>
  );
}

/** Full canvas — used inside a modal or on /stylist/compose. */
export function OutfitCanvasFull({ canvas, onClose, embedded = false, sessionId = null }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [dressingRoomOpen, setDressingRoomOpen] = useState(false);

  const candidatesById = useMemo(() => {
    const map = {};
    (canvas.candidates || []).forEach((c) => { map[c.candidate_id] = c; });
    return map;
  }, [canvas.candidates]);

  const slots = useMemo(() => canvas.slots || [], [canvas.slots]);
  const rejected = canvas.rejected || [];
  const market = canvas.marketplace_suggestions || [];
  const pro = canvas.professional_suggestion;

  const outfitItemsMap = useMemo(
    () => buildCanvasOutfitItemsMap(slots, candidatesById),
    [slots, candidatesById],
  );
  const tryOnItemsCount = Object.keys(outfitItemsMap).length;
  const tryOnOutfit = useMemo(
    () => ({
      name: canvas.summary || canvas.brief || t('components.outfitCanvas.your_outfit', { defaultValue: 'Your outfit' }),
      items: Object.values(outfitItemsMap),
    }),
    [canvas.summary, canvas.brief, outfitItemsMap, t],
  );

  const outfitColors = useMemo(() => {
    return (canvas.slots || [])
      .map((slot) => {
        if (slot.is_gap || !slot.candidate_id) return null;
        const cand = candidatesById[slot.candidate_id];
        if (!cand) return null;
        const name = cand.color || cand.color_name || (Array.isArray(cand.colors) && cand.colors[0]?.name) || null;
        return name ? { name } : null;
      })
      .filter(Boolean);
  }, [canvas.slots, candidatesById]);

  return (
    <div
      className={cn(
        'space-y-4',
        embedded ? '' : 'p-4 sm:p-6 overflow-y-auto',
      )}
      data-testid="outfit-canvas-full"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="h-4 w-4 text-primary-brand" />
            <span className="text-[20px] text-dark-brand font-bold">{t('nav.outfits', { defaultValue: 'Outfits' })}</span>
          </div>
          <h2 className="text-[14px] font-semibold text-text-brand">{canvas.summary || t('components.outfitCanvas.your_outfit', { defaultValue: 'Your outfit' })}</h2>
          {outfitColors.length >= 2 && (
            <div className="mt-1.5 mb-1">
              <HarmonyBadge colors={outfitColors} evaluation={canvas?.aesthetic_evaluation || null} />
            </div>
          )}
          {canvas.brief && (
            <p className="text-[12px] text-text-brand font-semibold mt-1">
              {t('components.outfitCanvas.brief', { defaultValue: 'Brief:' })}{' '}
              <span className="italic">{canvas.brief}</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShareModalOpen(true)}
            aria-label={t('stylist.shareOutfit', { defaultValue: 'Share Outfit' })}
            data-testid="outfit-canvas-share-btn"
          >
            <Share2 className="!h-3 !w-3" />
          </Button>
          {onClose && (
            <Button variant="ghost" size="icon" onClick={onClose} aria-label={t('common.close', { defaultValue: 'Close' })} data-testid="outfit-canvas-close">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {(canvas.weather_summary || canvas.calendar_summary) && (
        <div className="flex flex-wrap gap-1.5 text-[11px] text-text-brand">
          {canvas.weather_summary && (
            <span className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 font-medium">
              {canvas.weather_summary}
            </span>
          )}
          {canvas.calendar_summary && (
            <span className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 font-medium line-clamp-1">
              {canvas.calendar_summary}
            </span>
          )}
        </div>
      )}

      {canvas.detailed_rationale && (
        <p className="text-[14px] text-text-brand font-semibold">{canvas.detailed_rationale}</p>
      )}

      {/* 2D Avatar Try-On + 3D Try-On CTA */}
      {tryOnItemsCount > 0 && (
        <div className="space-y-2">
          <div className="w-full rounded-[12px] overflow-hidden bg-[#f8f6f2] border border-border flex justify-center">
            <div className="w-full max-w-[290px]">
              <OutfitAvatarViewer
                shapeParams={user?.avatar_shape_params || {}}
                measurements={user?.body_measurements || user?.measurements}
                skinColor={user?.skin_tone}
                hair={user?.hair}
                sex={user?.gender || user?.sex || 'female'}
                outfitItemsMap={outfitItemsMap}
                onItemClick={(id) => {
                  if (id) {
                    onClose?.();
                    navigate(`/closet/${id}`);
                  }
                }}
                initialEvaluation={canvas?.aesthetic_evaluation || null}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDressingRoomOpen(true)}
              className="rounded-full text-xs font-semibold bg-[#111315] hover:bg-[#1e2124] text-white border-[#111315] px-4 inline-flex items-center gap-1.5"
              data-testid="outfit-canvas-3d-tryon-btn"
            >
              <Sparkles className="!h-3.5 !w-3.5 text-sky-400" />
              <span>{t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Selected slots */}
      <div>
        <div className="text-[14px] font-semibold text-text-brand mb-2">{t('components.outfitCanvas.the_look', { defaultValue: 'The look' })}</div>
        <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
          {slots.map((slot, i) => {
            const cand = slot.candidate_id ? candidatesById[slot.candidate_id] : null;
            return (
              <SlotCard
                key={slot.role + i}
                slot={slot}
                candidate={cand}
                onOpen={
                  !slot.is_gap && cand?.closet_item_id
                    ? () => {
                        onClose?.();
                        navigate(`/closet/${cand.closet_item_id}`);
                      }
                    : undefined
                }
              />
            );
          })}
        </div>
        {slots.some((s) => !s.is_gap && s.rationale) && (
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {slots
              .filter((s) => !s.is_gap && s.rationale)
              .map((s, i) => (
                <li key={`rat-${s.role}-${i}`}>
                  <span className="font-semibold text-foreground">{labelForRole(s.role, t)}:</span>{' '}
                  {s.rationale}
                </li>
              ))}
          </ul>
        )}
      </div>

      {/* Rejected */}
      {rejected.length > 0 && (
        <div>
          <div className="flex items-center gap-2 text-[14px] font-semibold text-text-brand mb-2">
            <AlertTriangle className="!h-4 !w-4 text-destructive" />
            {t('components.outfitCanvas.rejected_count', { count: rejected.length, defaultValue: `Rejected (${rejected.length})` })}
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            {rejected.map((r, i) => (
              <RejectedRow key={r.candidate_id + i} reject={r} candidate={candidatesById[r.candidate_id]} />
            ))}
          </div>
        </div>
      )}

      {/* Marketplace strip */}
      {market.length > 0 && (
        <div>
          <div className="flex items-center gap-2 text-[14px] font-semibold text-text-brand mb-2">
            <ShoppingBag className="!h-4 !w-4 text-yellow-brand" />
            {t('components.outfitCanvas.marketplace_matches_count', { count: market.length, defaultValue: `Marketplace matches (${market.length})` })}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1">
            {market.map((s) => <MarketplaceCard key={s.listing_id} s={s} />)}
          </div>
        </div>
      )}

      {/* Professional referral */}
      {pro && (
        <div>
          <div className="flex items-center gap-2 text-[14px] font-semibold text-text-brand mb-2">{t('stylist.proHelp', { defaultValue: 'A pro can help' })}</div>
          <ProfessionalCard pro={pro} />
        </div>
      )}

      <ShareOutfitModal
        open={shareModalOpen}
        onOpenChange={setShareModalOpen}
        outfit={canvas}
        sessionId={sessionId}
      />
      {dressingRoomOpen && (
        <Suspense fallback={null}>
          <DressingRoom3D
            open={dressingRoomOpen}
            onOpenChange={setDressingRoomOpen}
            outfit={tryOnOutfit}
            outfitItems={outfitItemsMap}
            measurements={user?.body_measurements || user?.measurements}
            sex={user?.gender || user?.sex || 'female'}
            skinColor={user?.skin_tone}
            hair={user?.hair}
            shapeParams={user?.avatar_shape_params || {}}
            closetItems={closetStore.getItemsSnapshot() || []}
          />
        </Suspense>
      )}
    </div>
  );
}

/** Convenience wrapper: button + modal, all in one. */
export function OutfitCanvasMessage({ canvas, sessionId = null }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <OutfitCanvasPreview canvas={canvas} onExpand={() => setOpen(true)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-w-2xl w-full max-h-[88vh] overflow-y-auto p-0 bg-background border border-border rounded-[12px] shadow-xl gap-0 [&>button]:hidden"
          data-testid="outfit-canvas-modal"
        >
          <DialogTitle className="sr-only">
            {canvas?.summary || t('components.outfitCanvas.your_outfit', { defaultValue: 'Your outfit' })}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('components.outfitCanvas.the_look', { defaultValue: 'The look' })}
          </DialogDescription>
          <OutfitCanvasFull canvas={canvas} onClose={() => setOpen(false)} sessionId={sessionId} />
        </DialogContent>
      </Dialog>
    </>
  );
}
