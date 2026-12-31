import React, { useEffect, useMemo, lazy, Suspense } from 'react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { userStore } from '@/lib/api';
import { isMaleGender } from '@/lib/gender';
import { getFullAvatarAnatomy } from '@/lib/avatarAnatomyHelpers';
import {
  FittedGarmentLayer,
  FittedHeadwearOverlay,
  resolveOnboardingAvatarFit,
} from './AvatarViewer2D';
import { isClosedOuterwear } from '@/lib/closetGarmentFitter';
import { isSleevelessVestGarment } from '@/lib/avatarViewer2DMath';
import { useOutfitEvaluation } from '@/lib/outfitAesthetics';
import { closetStore } from '@/lib/closetStore';
import { normalizeOutfitPiecePreviewSlots } from '@/lib/garmentStageNormalizer';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';

const DynamicAvatar = lazy(() => import('./DynamicAvatar'));

/**
 * OutfitPiecePreview
 *
 * High-performance outfit card component for Saved Outfits & Daily Suggestions.
 * Renders the canonical 3D DynamicAvatar (using shared WebGL snapshot pooling)
 * at Layer 1 (z-[1]), and overlays the outfit pieces directly on top (z-[10]..z-[50]).
 */
export default function OutfitPiecePreview({
  outfit,
  outfitItems,
  className = '',
  onItemClick,
  sex,
  skinColor,
  measurements,
  shapeParams,
  hair,
  showAvatar = true,
  weather = null,
  occasion = 'daily',
  location = null,
  closetItems = null,
  onReplaceItem = null,
  showAestheticNotice = true,
  initialEvaluation = null,
  onEvaluationChange = null,
  thumbnailMode = false,
}) {
  // User profile resolution with instant local fallback
  const { user } = useAuth?.() || {};
  const storedUser = user || userStore?.get?.() || {};
  const effectiveProfile = storedUser?.profile || storedUser || {};

  const rawSex =
    sex ||
    effectiveProfile?.sex ||
    effectiveProfile?.gender ||
    storedUser?.sex ||
    storedUser?.gender ||
    'female';
  const effectiveSex = isMaleGender(rawSex) ? 'male' : 'female';

  const rawSkin =
    skinColor ||
    effectiveProfile?.skin_tone ||
    effectiveProfile?.skinColor ||
    storedUser?.skin_tone ||
    '#E0AC69';
  const effectiveSkinColor =
    String(rawSkin).trim().toLowerCase() === '#9ca3af' ? '#E0AC69' : rawSkin;

  const rawMeasurements = useMemo(
    () =>
      measurements ||
      effectiveProfile?.body_measurements ||
      effectiveProfile?.measurements ||
      storedUser?.body_measurements ||
      storedUser?.measurements ||
      {},
    [
      measurements,
      effectiveProfile?.body_measurements,
      effectiveProfile?.measurements,
      storedUser?.body_measurements,
      storedUser?.measurements,
    ]
  );

  const rawHair = useMemo(() => {
    return hair || effectiveProfile?.hair || storedUser?.hair || {};
  }, [hair, effectiveProfile?.hair, storedUser?.hair]);

  const effectiveShapeParams =
    shapeParams ||
    effectiveProfile?.shape_params ||
    effectiveProfile?.shapeParams ||
    storedUser?.avatar_shape_params ||
    {};

  const evalClosetItems = useMemo(
    () => closetItems || closetStore.getSnapshot?.().items || [],
    [closetItems]
  );

  // Extract and categorize items into slots via unified garmentStageNormalizer
  const slots = useMemo(
    () =>
      normalizeOutfitPiecePreviewSlots({
        outfit,
        outfitItems,
        allClosetItems: evalClosetItems,
      }),
    [outfit, outfitItems, evalClosetItems]
  );

  const liveAnatomy = useMemo(() => {
    const isMale = effectiveSex === 'male';
    return getFullAvatarAnatomy({
      height: Number(rawMeasurements?.height || rawMeasurements?.height_cm) || (isMale ? 178 : 168),
      shoulders: Number(rawMeasurements?.shoulders || rawMeasurements?.shoulders_cm) || (isMale ? 44 : 38),
      chest: Number(rawMeasurements?.chest || rawMeasurements?.chest_cm) || (isMale ? 98 : 88),
      waist: Number(rawMeasurements?.waist || rawMeasurements?.waist_cm) || (isMale ? 82 : 68),
      hip: Number(rawMeasurements?.hip || rawMeasurements?.hips || rawMeasurements?.hips_cm) || (isMale ? 96 : 94),
      armLength: Number(rawMeasurements?.armLength || rawMeasurements?.arm_length) || (isMale ? 64 : 58),
      inseam: Number(rawMeasurements?.inseam || rawMeasurements?.inseam_cm) || (isMale ? 82 : 76),
      footLength: Number(rawMeasurements?.footLength || rawMeasurements?.foot_length) || (isMale ? 27.0 : 24.5),
      gender: effectiveSex,
    });
  }, [rawMeasurements, effectiveSex]);

  const hasDress = Boolean(slots.dress);
  const hasOuterwear = Boolean(slots.outerwear);
  const hasSleevedOuterwear = Boolean(
    slots.outerwear && !isSleevelessVestGarment(slots.outerwear)
  );
  const evalSlotList = useMemo(
    () =>
      [
        slots.outerwear,
        slots.top,
        slots.dress,
        slots.bottom,
        slots.shoes,
        slots.belt,
        slots.bag,
        slots.headwear,
        ...(slots.others || []),
      ].filter(Boolean),
    [slots]
  );
  const rawAestheticEval = useOutfitEvaluation(evalSlotList, {
    weather: weather || outfit?.weather || null,
    occasion: occasion || outfit?.occasion || 'daily',
    location: location || null,
    targetDate: outfit?.usage?.date || null,
    closetItems: evalClosetItems,
    initialEvaluation: initialEvaluation || outfit?.aesthetic_evaluation || null,
    enabled: !thumbnailMode && showAestheticNotice !== false,
  });
  const aestheticEval = useMemo(() => {
    const serverGap = outfit?.aesthetic_evaluation?.wardrobe_gap_note || null;
    if (!rawAestheticEval) {
      return serverGap ? { wardrobe_gap_note: serverGap, issues: [] } : null;
    }
    if (serverGap && !rawAestheticEval.wardrobe_gap_note) {
      return { ...rawAestheticEval, wardrobe_gap_note: serverGap };
    }
    return rawAestheticEval;
  }, [rawAestheticEval, outfit]);
  const tightOverLooseConflict = aestheticEval?.tightOverLooseConflict || null;

  useEffect(() => {
    onEvaluationChange?.(aestheticEval);
  }, [aestheticEval, onEvaluationChange]);
  const totalPlaced =
    (slots.headwear ? 1 : 0) +
    (slots.outerwear ? 1 : 0) +
    (slots.top ? 1 : 0) +
    (slots.dress ? 1 : 0) +
    (slots.bottom ? 1 : 0) +
    (slots.shoes ? 1 : 0) +
    (slots.bag ? 1 : 0) +
    (slots.belt ? 1 : 0) +
    slots.others.length;

  if (totalPlaced === 0 && !showAvatar) {
    return (
      <div
        className={cn(
          'relative w-full h-full flex items-center justify-center bg-stone-100/80 dark:bg-stone-900/40 text-stone-600 text-xs select-none',
          className
        )}
        data-testid="outfit-piece-preview-empty"
      >
        <span className="text-2xl opacity-40">👔</span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'relative w-full h-full overflow-hidden select-none flex items-center justify-center bg-gradient-to-b from-stone-50/70 via-stone-100/60 to-stone-200/50 dark:from-slate-900/80 dark:via-slate-900/60 dark:to-slate-800/80',
        className
      )}
      data-testid="outfit-piece-preview"
    >
      {/* 200x450 Coordinate Frame: Locks 3D Avatar and All Garments in 1:1 Anatomical Alignment */}
      <div className="relative h-full w-auto aspect-[200/450] max-h-full max-w-full flex items-center justify-center mx-auto select-none">
        
        {/* ─── Layer 1: Canonical 3D Avatar Base (Rendered UNDER all clothing layers at zIndex 1) ─── */}
        {showAvatar && (
          <div className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 1 }}>
            <Suspense fallback={null}>
              <DynamicAvatar
                height={rawMeasurements?.height}
                shoulders={rawMeasurements?.shoulders}
                chest={rawMeasurements?.chest}
                waist={rawMeasurements?.waist}
                hip={rawMeasurements?.hip || rawMeasurements?.hips}
                armLength={rawMeasurements?.armLength || rawMeasurements?.arm_length}
                inseam={rawMeasurements?.inseam}
                footLength={rawMeasurements?.footLength}
                gender={effectiveSex}
                skinColor={effectiveSkinColor}
                hair={rawHair}
                shapeParams={effectiveShapeParams}
                showGuideLines={false}
                interactive={false}
                className="w-full h-full"
              />
            </Suspense>
          </div>
        )}

        {/* ─── Layer 2: Garments OVERLAYING the Avatar (zIndex 10 - 50) ─── */}

        {/* Bottom (Pants, Skirts, Shorts) -> zIndex 10 */}
        {slots.bottom && !hasDress && (
          <FittedGarmentLayer
            key={`preview-bottom-${slots.bottom.id || slots.bottom.imageUrl}`}
            garment={slots.bottom}
            avatarFit={resolveOnboardingAvatarFit(slots.bottom)}
            liveAnatomy={liveAnatomy}
            roleKey="bottom"
            clickable={Boolean(onItemClick && (slots.bottom.id || slots.bottom.closet_item_id))}
            onClick={
              onItemClick && (slots.bottom.id || slots.bottom.closet_item_id)
                ? (e) => {
                    e.stopPropagation();
                    onItemClick(slots.bottom.id || slots.bottom.closet_item_id);
                  }
                : undefined
            }
            zIndexClass="z-[10]"
            altText={slots.bottom.title || slots.bottom.name || 'Bottom'}
            thumbnailMode={thumbnailMode}
          />
        )}

        {/* Footwear / Shoes -> zIndex 15 */}
        {slots.shoes && (
          <FittedGarmentLayer
            key={`preview-shoes-${slots.shoes.id || slots.shoes.imageUrl}`}
            garment={slots.shoes}
            avatarFit={resolveOnboardingAvatarFit(slots.shoes)}
            liveAnatomy={liveAnatomy}
            roleKey="shoes"
            clickable={Boolean(onItemClick && (slots.shoes.id || slots.shoes.closet_item_id))}
            onClick={
              onItemClick && (slots.shoes.id || slots.shoes.closet_item_id)
                ? (e) => {
                    e.stopPropagation();
                    onItemClick(slots.shoes.id || slots.shoes.closet_item_id);
                  }
                : undefined
            }
            zIndexClass="z-[15]"
            altText={slots.shoes.title || slots.shoes.name || 'Shoes'}
            thumbnailMode={thumbnailMode}
          />
        )}

        {/* Dress Mode -> zIndex 20 */}
        {hasDress && (
          <FittedGarmentLayer
            key={`preview-dress-${slots.dress.id || slots.dress.imageUrl}`}
            garment={slots.dress}
            avatarFit={resolveOnboardingAvatarFit(slots.dress)}
            liveAnatomy={liveAnatomy}
            roleKey="dress"
            hasOuterwear={hasOuterwear}
            hasSleevedOuterwear={hasSleevedOuterwear}
            tightOverLooseConflict={tightOverLooseConflict}
            clickable={Boolean(onItemClick && (slots.dress.id || slots.dress.closet_item_id))}
            onClick={
              onItemClick && (slots.dress.id || slots.dress.closet_item_id)
                ? (e) => {
                    e.stopPropagation();
                    onItemClick(slots.dress.id || slots.dress.closet_item_id);
                  }
                : undefined
            }
            zIndexClass="z-[20]"
            altText={slots.dress.title || slots.dress.name || 'Dress'}
            thumbnailMode={thumbnailMode}
          />
        )}

        {/* Top (Shirts, Tees, Blouses, Sweaters) -> zIndex 20 */}
        {slots.top && !hasDress && (!isClosedOuterwear(slots.outerwear) || Boolean(tightOverLooseConflict)) && (
          <FittedGarmentLayer
            key={`preview-top-${slots.top.id || slots.top.imageUrl}`}
            garment={slots.top}
            avatarFit={resolveOnboardingAvatarFit(slots.top)}
            liveAnatomy={liveAnatomy}
            roleKey="top"
            hasOuterwear={hasOuterwear}
            hasSleevedOuterwear={hasSleevedOuterwear}
            tightOverLooseConflict={tightOverLooseConflict}
            clickable={Boolean(onItemClick && (slots.top.id || slots.top.closet_item_id))}
            onClick={
              onItemClick && (slots.top.id || slots.top.closet_item_id)
                ? (e) => {
                    e.stopPropagation();
                    onItemClick(slots.top.id || slots.top.closet_item_id);
                  }
                : undefined
            }
            zIndexClass="z-[20]"
            altText={slots.top.title || slots.top.name || 'Top'}
            thumbnailMode={thumbnailMode}
          />
        )}

        {/* Belt -> zIndex 25 */}
        {slots.belt && (
          <div
            className="absolute top-[40.2%] left-1/2 -translate-x-1/2 w-[58%] h-[4.5%] pointer-events-none flex items-center justify-center"
            style={{ zIndex: 25 }}
            title={slots.belt.title || slots.belt.name}
          >
            <img
              src={slots.belt.imageUrl}
              alt=""
              loading="lazy"
              className="w-full h-full object-contain object-center filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.14)]"
            />
          </div>
        )}

        {/* Outerwear (Jackets, Blazers, Coats, Cardigans) -> zIndex 30 */}
        {slots.outerwear && (
          <FittedGarmentLayer
            key={`preview-outerwear-${slots.outerwear.id || slots.outerwear.imageUrl}`}
            garment={slots.outerwear}
            avatarFit={resolveOnboardingAvatarFit(slots.outerwear)}
            liveAnatomy={liveAnatomy}
            roleKey="outerwear"
            tightOverLooseConflict={tightOverLooseConflict}
            clickable={Boolean(onItemClick && (slots.outerwear.id || slots.outerwear.closet_item_id))}
            onClick={
              onItemClick && (slots.outerwear.id || slots.outerwear.closet_item_id)
                ? (e) => {
                    e.stopPropagation();
                    onItemClick(slots.outerwear.id || slots.outerwear.closet_item_id);
                  }
                : undefined
            }
            zIndexClass="z-[30]"
            altText={slots.outerwear.title || slots.outerwear.name || 'Outerwear'}
            thumbnailMode={thumbnailMode}
          />
        )}

        {/* Bag -> zIndex 35 */}
        {slots.bag && (
          <div
            className="absolute top-[44%] right-[-6%] w-[38%] h-[30%] pointer-events-none flex items-center justify-center"
            style={{ zIndex: 35 }}
            title={slots.bag.title || slots.bag.name}
          >
            <img
              src={slots.bag.imageUrl}
              alt=""
              loading="lazy"
              className="w-full h-full object-contain filter drop-shadow-[0_4px_8px_rgba(0,0,0,0.16)]"
            />
          </div>
        )}

        {/* Headwear -> zIndex 50 */}
        {slots.headwear && (
          <FittedHeadwearOverlay
            key={`preview-headwear-${slots.headwear.id || slots.headwear.imageUrl}`}
            garment={slots.headwear}
            liveAnatomy={liveAnatomy}
            alt={slots.headwear.title || slots.headwear.name || ''}
            title={slots.headwear.title || slots.headwear.name}
            zIndexClass="z-[50]"
            filterClassName="filter drop-shadow-[0_4px_6px_rgba(0,0,0,0.12)] transition-transform duration-200"
          />
        )}

        {/* Fallback for unclassified single items */}
        {!slots.top && !slots.bottom && !slots.dress && !slots.outerwear && slots.others.length > 0 && (
          <div
            className="absolute inset-0 p-4 flex items-center justify-center pointer-events-none"
            style={{ zIndex: 20 }}
          >
            <img
              src={slots.others[0].imageUrl}
              alt=""
              loading="lazy"
              className="max-w-[85%] max-h-[85%] object-contain filter drop-shadow-[0_4px_8px_rgba(0,0,0,0.14)]"
            />
          </div>
        )}

      </div>
      {!thumbnailMode && showAestheticNotice && aestheticEval && (aestheticEval.issues.length > 0 || aestheticEval.wardrobe_gap_note) && (
        <div
          className="absolute bottom-2 start-2 end-2 z-[60] max-h-[85%] overflow-y-auto pointer-events-auto"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <OutfitAestheticNotice
            evaluation={aestheticEval}
            compact={true}
            outfitItems={evalSlotList}
            closetItems={evalClosetItems}
            onReplaceItem={onReplaceItem}
          />
        </div>
      )}
    </div>
  );
}
