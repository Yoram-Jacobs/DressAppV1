import React, { useMemo } from 'react';
import { bestImageUrl, resolveMediaUrl } from '@/lib/itemImage';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { userStore } from '@/lib/api';
import { isMaleGender } from '@/lib/gender';
import DynamicAvatar, { getFullAvatarAnatomy } from './DynamicAvatar';
import {
  FittedGarmentLayer,
  FittedHeadwearOverlay,
  resolveOnboardingAvatarFit,
} from './AvatarViewer2D';
import { isClosedOuterwear } from '@/lib/closetGarmentFitter';
import { useOutfitEvaluation } from '@/lib/outfitAesthetics';
import { closetStore } from '@/lib/closetStore';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';

/**
 * Normalizes an outfit piece to get its transparent studio image URL.
 */
function getPieceImageUrl(piece) {
  if (!piece) return null;
  const best = bestImageUrl(piece);
  if (best) return best;
  const raw =
    piece.imageUrl ||
    piece.url ||
    piece.image ||
    piece.cutout_url ||
    piece.reconstruct_image_url ||
    piece.reconstructed_image_url ||
    piece.clean_image_url ||
    piece.segmented_image_url ||
    piece.image_url ||
    piece.thumbnail_data_url ||
    piece.photo_url ||
    null;
  return resolveMediaUrl(raw);
}

/**
 * Resolves a piece's anatomical clothing role (top, bottom, shoes, dress, outerwear, etc.)
 */
function categorizePiece(piece, roleHint = '') {
  if (!piece) return 'accessory';
  const role = String(piece.role || roleHint || '').toLowerCase().trim();
  if (role === 'top' || role === 'upper' || role === 'shirt') return 'top';
  if (role === 'bottom' || role === 'lower' || role === 'pants' || role === 'trousers' || role === 'skirt') return 'bottom';
  if (role === 'shoes' || role === 'shoe' || role === 'footwear') return 'shoes';
  if (role === 'dress' || role === 'dresses' || role === 'full_body' || role === 'one_piece') return 'dress';
  if (role === 'outerwear' || role === 'jacket' || role === 'coat' || role === 'blazer') return 'outerwear';
  if (role === 'headwear' || role === 'hat' || role === 'cap') return 'headwear';
  if (role === 'bag' || role === 'bags') return 'bag';
  if (role === 'belt') return 'belt';

  const category = String(piece.category || '').toLowerCase().trim();
  const subCategory = String(piece.sub_category || '').toLowerCase().trim();
  const title = String(piece.name || piece.title || '').toLowerCase().trim();
  const text = `${category} ${subCategory} ${title}`;

  if (/\b(dresses?|gowns?|jumpsuits?|rompers?|overalls?|one_piece|שמלה|שמלות|אוברול|فستان)\b/i.test(text)) {
    return 'dress';
  }
  if (/\b(jackets?|coats?|blazers?|parkas?|vests?|מעיל|ז'קט|ג'קט|בלייזר|וסט|جاكيت|معطف)\b/i.test(text)) {
    return 'outerwear';
  }
  if (/\b(shoes?|sneakers?|boots?|sandals?|heels?|loafers?|slippers?|נעליים|סניקרס|מגפיים|סנדלים|עקבים|מוקסינים|חذاء|أحذية)\b/i.test(text)) {
    return 'shoes';
  }
  if (/\b(pants?|jeans?|trousers?|shorts?|skirts?|joggers?|sweatpants?|מכנסיים|מכנס|ג'ינס|שורטס|חצאית|טייץ|טרנינג|بنطال|تنورة)\b/i.test(text)) {
    return 'bottom';
  }
  if (/\b(shirts?|tees?|t-shirts?|tops?|blouses?|sweaters?|hoodies?|polos?|חולצה|חולצות|גופייה|סוודר|קפוצ'ון|סריג|قميص|بلوزة|كنزة)\b/i.test(text)) {
    return 'top';
  }
  if (/\b(hats?|caps?|beanies?|berets?|כובע|קסקט|ברט|קובע|קפלוש|טמבל|כיפה|טרבוש|قبعة)\b/i.test(text)) {
    return 'headwear';
  }
  if (/\b(bags?|backpacks?|totes?|purses?|תיק|ארנק|תרמיל|ילקוט|حقيبة|شنطة)\b/i.test(text)) {
    return 'bag';
  }
  if (/\b(belts?|חגורה|חגורות|حزام)\b/i.test(text)) {
    return 'belt';
  }

  return 'accessory';
}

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

  const rawMeasurements =
    measurements ||
    effectiveProfile?.body_measurements ||
    effectiveProfile?.measurements ||
    storedUser?.body_measurements ||
    storedUser?.measurements ||
    {};

  const rawHair = useMemo(() => {
    return hair || effectiveProfile?.hair || storedUser?.hair || {};
  }, [hair, effectiveProfile?.hair, storedUser?.hair]);

  const effectiveShapeParams =
    shapeParams ||
    effectiveProfile?.shape_params ||
    effectiveProfile?.shapeParams ||
    storedUser?.avatar_shape_params ||
    {};

  // Extract and categorize items into slots
  const slots = useMemo(() => {
    const rawList = [];

    if (outfitItems && typeof outfitItems === 'object') {
      Object.entries(outfitItems).forEach(([key, val]) => {
        if (val) rawList.push({ piece: val, roleHint: key.split('_')[0] });
      });
    } else if (outfit) {
      const garments = Array.isArray(outfit.garments) && outfit.garments.length > 0
        ? outfit.garments
        : (Array.isArray(outfit.items) ? outfit.items : []);
      garments.forEach((g) => {
        if (g) rawList.push({ piece: g, roleHint: g.role || g.category });
      });
    }

    const categorized = {
      headwear: null,
      outerwear: null,
      top: null,
      dress: null,
      bottom: null,
      shoes: null,
      bag: null,
      belt: null,
      others: [],
    };

    rawList.forEach(({ piece, roleHint }) => {
      const slot = categorizePiece(piece, roleHint);
      const url = getPieceImageUrl(piece);
      if (!url) return;

      const itemData = {
        ...piece,
        url: url,
        imageUrl: url,
      };

      if (slot === 'dress') {
        if (!categorized.dress) categorized.dress = itemData;
      } else if (slot === 'top') {
        if (!categorized.top) categorized.top = itemData;
      } else if (slot === 'bottom') {
        if (!categorized.bottom) categorized.bottom = itemData;
      } else if (slot === 'shoes') {
        if (!categorized.shoes) categorized.shoes = itemData;
      } else if (slot === 'outerwear') {
        if (!categorized.outerwear) categorized.outerwear = itemData;
      } else if (slot === 'headwear') {
        if (!categorized.headwear) categorized.headwear = itemData;
      } else if (slot === 'bag') {
        if (!categorized.bag) categorized.bag = itemData;
      } else if (slot === 'belt') {
        if (!categorized.belt) categorized.belt = itemData;
      } else {
        categorized.others.push(itemData);
      }
    });

    return categorized;
  }, [outfit, outfitItems]);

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
  const evalClosetItems = useMemo(
    () => closetItems || closetStore.getSnapshot?.().items || [],
    [closetItems]
  );
  const rawAestheticEval = useOutfitEvaluation(evalSlotList, {
    weather: weather || outfit?.weather || null,
    occasion: occasion || outfit?.occasion || 'daily',
    location: location || null,
    closetItems: evalClosetItems,
    initialEvaluation: outfit?.aesthetic_evaluation || null,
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
          'relative w-full h-full flex items-center justify-center bg-stone-100/80 dark:bg-stone-900/40 text-stone-400 text-xs select-none',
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
            hasOuterwear={Boolean(slots.outerwear)}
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
            hasOuterwear={Boolean(slots.outerwear)}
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
      {showAestheticNotice && aestheticEval && (aestheticEval.issues.length > 0 || aestheticEval.wardrobe_gap_note) && (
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
