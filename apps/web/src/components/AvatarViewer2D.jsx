import { useMemo, useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';
import { bestImageUrl, resolveMediaUrl } from '@/lib/itemImage';
import { closetStore } from '@/lib/closetStore';
import { useAuth } from '@/lib/auth';
import { isMaleGender } from '@/lib/gender';
import ImageWithPlaceholder from '@/components/ImageWithPlaceholder';
import {
  getAvatarGeometry,
  getFullAvatarAnatomy,
  getDefaultAvatarAnatomy,
  warpDefaultAvatarPoint,
} from '@/lib/avatarAnatomyHelpers';
import {
  fitClosetGarmentToDefaultAvatar,
  evictFittedClosetGarmentCache,
  fitHeadwearForAvatar2D,
  classifyHeadwear2D,
  extractBodyPhotoAnatomy,
  isClosedOuterwear,
} from '@/lib/closetGarmentFitter';
import { useOutfitEvaluation } from '@/lib/outfitAesthetics';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';
import { normalizeAvatarViewerGarments } from '@/lib/garmentStageNormalizer';
import { isSleevelessVestText } from '@/lib/garmentClassifier';
import {
  detectGarmentInteriorOpening,
  applyInteriorOpeningAlphaMask,
  buildOpenFrontBackPanelCanvas,
  buildCollarBackPanelCanvas,
} from '@/lib/fabricPixelSynth';
import { labelForRole } from '@/lib/taxonomy';

import {
  FITTED_AVATAR_SLOTS,
  isSleevelessVestGarment,
  getBottomTopography,
  isStraplessGarment,
  getDressTopography,
  getTopTopography,
  getOuterwearTopography,
  calculateGarmentShoulderLine,
  computeEyewearLevelTransform,
} from '@/lib/avatarViewer2DMath';
export {
  FITTED_AVATAR_SLOTS,
  getBottomTopography,
  isStraplessGarment,
  getDressTopography,
  getTopTopography,
  getOuterwearTopography,
  calculateGarmentShoulderLine,
};

const DynamicAvatar = lazy(() => import('./DynamicAvatar'));
const DressingRoom3D = lazy(() => import('./DressingRoom3D'));

const trimmedImageCache = new Map();
const trimmedImageMetricsCache = new Map();

function AutoTrimmedGarmentImage({
  src,
  placeholder,
  alt,
  objectFitMode = 'contain',
  imgAlignClass = 'object-top',
  autoLevelEyewear = false,
  onMetricsReady
}) {
  const cacheKey = src ? (autoLevelEyewear ? `eyewear_lvl::${src}` : src) : src;
  const [activeSrc, setActiveSrc] = useState(() => (cacheKey && trimmedImageCache.has(cacheKey) ? trimmedImageCache.get(cacheKey) : src));

  useEffect(() => {
    if (!src || typeof src !== 'string' || src.startsWith('data:image/svg')) {
      setActiveSrc(src);
      return;
    }

    if (trimmedImageCache.has(cacheKey)) {
      setActiveSrc(trimmedImageCache.get(cacheKey));
      if (onMetricsReady && trimmedImageMetricsCache.has(cacheKey)) {
        onMetricsReady(trimmedImageMetricsCache.get(cacheKey));
      }
      return;
    }

    let isMounted = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (!w || !h) {
          if (isMounted) setActiveSrc(src);
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);

        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        let minX = w, minY = h, maxX = 0, maxY = 0;
        let hasAlpha = false;

        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const a = data[(y * w + x) * 4 + 3];
            if (a > 20) {
              hasAlpha = true;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (!hasAlpha) {
          trimmedImageCache.set(cacheKey, src);
          if (isMounted) setActiveSrc(src);
          return;
        }

        let cropW = Math.max(1, maxX - minX + 1);
        let cropH = Math.max(1, maxY - minY + 1);

        let cropCanvas = document.createElement('canvas');
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
        cropCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

        // Analyze alpha channel on cropped garment to calculate shoulder line / eyewear orientation
        let croppedImgData = cropCtx.getImageData(0, 0, cropW, cropH);
        let croppedData = croppedImgData.data;
        let croppedAlpha = new Uint8ClampedArray(cropW * cropH);
        for (let i = 0; i < cropW * cropH; i++) {
          croppedAlpha[i] = croppedData[i * 4 + 3];
        }

        let eyewearCenterXRatio = 0.5;
        let eyewearCenterYRatio = 0.5;
        let didRotateEyewear = false;
        if (autoLevelEyewear) {
          const lvl = computeEyewearLevelTransform(croppedAlpha, cropW, cropH);
          eyewearCenterXRatio = lvl.centerXRatio;
          eyewearCenterYRatio = lvl.centerYRatio;
          if (lvl.shouldRotate) {
            const diag = Math.ceil(Math.hypot(cropW, cropH)) + 4;
            const rotCanvas = document.createElement('canvas');
            rotCanvas.width = diag;
            rotCanvas.height = diag;
            const rotCtx = rotCanvas.getContext('2d', { willReadFrequently: true });
            if (rotCtx) {
              rotCtx.translate(diag * 0.5, diag * 0.5);
              rotCtx.rotate(-lvl.angleRad);
              rotCtx.drawImage(cropCanvas, -cropW * 0.5, -cropH * 0.5);
              const rotData = rotCtx.getImageData(0, 0, diag, diag).data;
              let rMinX = diag, rMinY = diag, rMaxX = 0, rMaxY = 0;
              for (let y = 0; y < diag; y++) {
                const rowOff = y * diag;
                for (let x = 0; x < diag; x++) {
                  if (rotData[(rowOff + x) * 4 + 3] > 25) {
                    if (x < rMinX) rMinX = x;
                    if (x > rMaxX) rMaxX = x;
                    if (y < rMinY) rMinY = y;
                    if (y > rMaxY) rMaxY = y;
                  }
                }
              }
              if (rMaxX > rMinX && rMaxY > rMinY) {
                cropW = rMaxX - rMinX + 1;
                cropH = rMaxY - rMinY + 1;
                const tightCanvas = document.createElement('canvas');
                tightCanvas.width = cropW;
                tightCanvas.height = cropH;
                const tightCtx = tightCanvas.getContext('2d', { willReadFrequently: true });
                if (tightCtx) {
                  tightCtx.drawImage(rotCanvas, rMinX, rMinY, cropW, cropH, 0, 0, cropW, cropH);
                  cropCanvas = tightCanvas;
                  croppedImgData = tightCtx.getImageData(0, 0, cropW, cropH);
                  croppedData = croppedImgData.data;
                  croppedAlpha = new Uint8ClampedArray(cropW * cropH);
                  for (let i = 0; i < cropW * cropH; i++) {
                    croppedAlpha[i] = croppedData[i * 4 + 3];
                  }
                  const postLvl = computeEyewearLevelTransform(croppedAlpha, cropW, cropH);
                  eyewearCenterXRatio = postLvl.centerXRatio;
                  eyewearCenterYRatio = postLvl.centerYRatio;
                  didRotateEyewear = true;
                }
              }
            }
          }
        }

        const shoulderMetrics = calculateGarmentShoulderLine(croppedAlpha, cropW, cropH);
        const fullMetrics = {
          ...shoulderMetrics,
          aspectRatio: cropW / cropH,
          naturalWidth: cropW,
          naturalHeight: cropH,
          centerXRatio: eyewearCenterXRatio,
          centerYRatio: eyewearCenterYRatio,
        };
        trimmedImageMetricsCache.set(cacheKey, fullMetrics);
        if (onMetricsReady) onMetricsReady(fullMetrics);

        // If no significant padding (padding <= 3px on all sides) and not rotated, keep original url
        if (!didRotateEyewear && minX <= 3 && minY <= 3 && maxX >= w - 4 && maxY >= h - 4) {
          trimmedImageCache.set(cacheKey, src);
          if (isMounted) setActiveSrc(src);
          return;
        }

        const resultDataUrl = cropCanvas.toDataURL('image/png');
        trimmedImageCache.set(cacheKey, resultDataUrl);
        if (isMounted) setActiveSrc(resultDataUrl);
      } catch {
        // Fallback to src on any canvas/CORS error
        trimmedImageCache.set(cacheKey, src);
        if (isMounted) setActiveSrc(src);
      }
    };

    img.onerror = () => {
      if (isMounted) setActiveSrc(src);
    };

    img.src = src;

    return () => {
      isMounted = false;
    };
  }, [src, cacheKey, autoLevelEyewear, onMetricsReady]);

  return (
    <ImageWithPlaceholder
      src={activeSrc}
      placeholder={placeholder}
      alt={alt}
      objectFit={objectFitMode}
      imgClassName={imgAlignClass}
      className="w-full h-full"
    />
  );
}

const loadedOnboardingImageCache = new Map();
let cachedOnboardingById = null;
let cachedOnboardingDataset = null;
let onboardingDatasetPromise = null;
const onboardingDatasetListeners = new Set();

export function ensureOnboardingDatasetLoaded() {
  if (cachedOnboardingById && cachedOnboardingDataset) {
    return Promise.resolve();
  }
  if (!onboardingDatasetPromise) {
    onboardingDatasetPromise = import('@/lib/onboardingDataset')
      .then((mod) => {
        cachedOnboardingById = mod.ONBOARDING_DATASET_BY_ID || {};
        cachedOnboardingDataset = mod.ONBOARDING_STATIC_DATASET || [];
        onboardingDatasetListeners.forEach((fn) => {
          try { fn(); } catch {}
        });
      })
      .catch(() => {
        onboardingDatasetPromise = null;
      });
  }
  return onboardingDatasetPromise;
}

export function resolveOnboardingAvatarFit(garment) {
  if (!garment) return null;
  if (cachedOnboardingById) {
    if (garment.id && cachedOnboardingById[garment.id]?.avatar_fit) {
      return cachedOnboardingById[garment.id].avatar_fit;
    }
    const urlStr = String(garment.url || garment.image_url || '');
    const match = urlStr.match(/\/assets\/onboarding\/([a-z0-9_]+)\.(?:png|jpg)/i);
    if (match && match[1]) {
      const baseId = match[1].replace(/_cutout$/i, '');
      if (cachedOnboardingById[baseId]?.avatar_fit) {
        return cachedOnboardingById[baseId].avatar_fit;
      }
    }
    if (cachedOnboardingDataset) {
      const cleanUrl = urlStr.split('?')[0];
      const byTitle = cachedOnboardingDataset.find(
        (it) =>
          String(it.image_url || '').split('?')[0] === cleanUrl ||
          (garment.name && it.name === garment.name)
      );
      if (byTitle?.avatar_fit) {
        return byTitle.avatar_fit;
      }
    }
  } else if (
    String(garment.url || garment.image_url || '').includes('/assets/onboarding/')
  ) {
    ensureOnboardingDatasetLoaded();
  }
  if (garment.avatar_fit && garment.avatar_fit.default_viewbox) {
    return garment.avatar_fit;
  }
  return null;
}

function resolveEffectiveGarmentUrl(garment) {
  if (garment?.avatar_overlay_url) {
    return garment.avatar_overlay_url;
  }
  const rawUrl = String(garment?.url || garment?.image_url || '');
  if (!rawUrl) return '';
  if (cachedOnboardingById) {
    if (garment?.id && cachedOnboardingById[garment.id]) {
      return (
        cachedOnboardingById[garment.id].avatar_overlay_url ||
        cachedOnboardingById[garment.id].image_url
      );
    }
    const match = rawUrl.match(/\/assets\/onboarding\/([a-z0-9_]+)\.(?:png|jpg)/i);
    if (match && match[1]) {
      const baseId = match[1].replace(/_cutout$/i, '');
      if (cachedOnboardingById[baseId]) {
        return (
          cachedOnboardingById[baseId].avatar_overlay_url ||
          cachedOnboardingById[baseId].image_url
        );
      }
    }
  } else if (rawUrl.includes('/assets/onboarding/')) {
    ensureOnboardingDatasetLoaded();
  }
  return rawUrl;
}

/**
 * Dynamically warps a pre-fitted onboarding garment OR any closet garment (fitted
 * via the Hybrid Real-Photo Alpha-Contour + Cubic-Bezier Reconstruction engine)
 * across 56 horizontal anatomical slices in `DynamicAvatar`'s `0 0 200 450` SVG
 * space so collar, shoulders, chest, waist, hips, knees, ankles, and feet resize
 * independently to hug the live avatar.
 */
/**
 * Anatomically sized & front-view projected headwear overlay shared by `AvatarViewer2D`
 * and `OutfitPiecePreview`. Straightens tilted flat-lay hats, foreshortens downward
 * baseball-cap visors into a crisp brow arch, and anchors tightly to skull landmarks.
 */
export function FittedHeadwearOverlay({
  garment,
  liveAnatomy,
  alt = '',
  title,
  zIndexClass = 'z-[50]',
  onClick,
  animateMotion = null,
  filterClassName = 'drop-shadow-md',
  bandanaStyle = null,
}) {
  const effectiveUrl = useMemo(
    () => resolveEffectiveGarmentUrl(garment) || String(garment?.imageUrl || garment?.clean_image_url || ''),
    [garment]
  );

  const [loadedImgEntry, setLoadedImgEntry] = useState(() => ({
    url: effectiveUrl || '',
    img: (effectiveUrl && loadedOnboardingImageCache.get(effectiveUrl)) || null,
  }));
  const loadedImg = !effectiveUrl
    ? null
    : loadedImgEntry.url === effectiveUrl
      ? loadedImgEntry.img
      : (loadedOnboardingImageCache.get(effectiveUrl) || null);

  useEffect(() => {
    if (!effectiveUrl || typeof Image === 'undefined') {
      if (!effectiveUrl) setLoadedImgEntry({ url: '', img: null });
      return;
    }
    if (loadedOnboardingImageCache.has(effectiveUrl)) {
      setLoadedImgEntry({ url: effectiveUrl, img: loadedOnboardingImageCache.get(effectiveUrl) });
      return;
    }
    setLoadedImgEntry({ url: effectiveUrl, img: null });
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedOnboardingImageCache.set(effectiveUrl, img);
      if (!cancelled) setLoadedImgEntry({ url: effectiveUrl, img });
    };
    img.onerror = () => {
      loadedOnboardingImageCache.set(effectiveUrl, null);
      if (!cancelled) setLoadedImgEntry({ url: effectiveUrl, img: null });
    };
    img.src = effectiveUrl;
    return () => {
      cancelled = true;
    };
  }, [effectiveUrl]);

  const fitted = useMemo(
    () => fitHeadwearForAvatar2D(garment, loadedImg, liveAnatomy, { bandanaStyle }),
    [garment, loadedImg, liveAnatomy, bandanaStyle]
  );

  const renderSrc = useMemo(() => {
    if (fitted?.dataUrl) return fitted.dataUrl;
    if (fitted?.canvas && typeof fitted.canvas.toDataURL === 'function') {
      try {
        const url = fitted.canvas.toDataURL('image/png');
        fitted.dataUrl = url;
        return url;
      } catch {
        return effectiveUrl;
      }
    }
    return effectiveUrl;
  }, [fitted, effectiveUrl]);

  if (!renderSrc) return null;

  const box = fitted?.box || { topPct: '7.5%', leftPct: '50%', widthPct: '18.8%', heightPct: '6.5%' };
  const clickable = typeof onClick === 'function';
  const boxStyle = {
    top: box.topPct,
    left: box.leftPct,
    width: box.widthPct,
    height: box.heightPct,
    zIndex: 50,
  };
  const baseClass = `absolute ${zIndexClass} ${clickable ? 'cursor-pointer hover:scale-[1.03] transition-transform pointer-events-auto' : 'pointer-events-none'} flex items-end justify-center`;

  if (animateMotion) {
    return (
      <motion.div
        data-testid="fitted-headwear-overlay"
        initial={animateMotion.initial || { opacity: 0, y: -10, x: '-50%' }}
        animate={animateMotion.animate || { opacity: 1, y: 0, x: '-50%' }}
        style={boxStyle}
        className={`${baseClass} ${filterClassName}`}
        onClick={onClick}
        title={title || alt}
      >
        <img
          src={renderSrc}
          alt={alt}
          className="w-full h-full object-contain object-bottom"
        />
      </motion.div>
    );
  }

  return (
    <div
      data-testid="fitted-headwear-overlay"
      style={{ ...boxStyle, transform: 'translateX(-50%)' }}
      className={baseClass}
      title={title || alt}
    >
      <img
        src={renderSrc}
        alt={alt}
        loading="lazy"
        className={`w-full h-full object-contain object-bottom ${filterClassName}`}
      />
    </div>
  );
}

export function FittedGarmentLayer({
  garment,
  avatarFit,
  liveAnatomy,
  roleKey,
  hasOuterwear = false,
  hasSleevedOuterwear = hasOuterwear,
  tightOverLooseConflict = null,
  clickable = false,
  onClick,
  zIndexClass = 'z-[20]',
  altText = 'Garment',
  redrawTick = 0,
  thumbnailMode = false,
}) {
  const canvasRef = useRef(null);
  const backCanvasRef = useRef(null);
  const recoveryAttemptedRef = useRef(new Set());
  const effectiveUrl = useMemo(() => resolveEffectiveGarmentUrl(garment), [garment]);
  const [loadedEntry, setLoadedEntry] = useState(() => ({
    url: effectiveUrl || '',
    img: (effectiveUrl && loadedOnboardingImageCache.get(effectiveUrl)) || null,
    done: Boolean(effectiveUrl && loadedOnboardingImageCache.has(effectiveUrl)),
  }));
  const loadedImg = !effectiveUrl
    ? null
    : loadedEntry.url === effectiveUrl
      ? loadedEntry.img
      : (loadedOnboardingImageCache.get(effectiveUrl) || null);
  const imgDone = !effectiveUrl
    ? true
    : loadedEntry.url === effectiveUrl
      ? loadedEntry.done
      : Boolean(loadedOnboardingImageCache.has(effectiveUrl));
  const [redrawCounter, setRedrawCounter] = useState(0);
  const [bakedLayerEntry, setBakedLayerEntry] = useState({ sig: '', url: null });

  // Redraw canvas whenever returning from 3D dressing room, window refocus, or visibility change
  useEffect(() => {
    const handleRedraw = () => {
      setTimeout(() => {
        setRedrawCounter((c) => c + 1);
      }, 50);
    };
    window.addEventListener('dressapp:redraw2d', handleRedraw);
    window.addEventListener('focus', handleRedraw);
    document.addEventListener('visibilitychange', handleRedraw);
    return () => {
      window.removeEventListener('dressapp:redraw2d', handleRedraw);
      window.removeEventListener('focus', handleRedraw);
      document.removeEventListener('visibilitychange', handleRedraw);
    };
  }, []);

  useEffect(() => {
    if (redrawTick > 0) {
      setRedrawCounter((c) => c + 1);
    }
  }, [redrawTick]);

  const defaultSex = useMemo(
    () => avatarFit?.default_sex || (liveAnatomy?.isMale ? 'male' : 'female'),
    [avatarFit?.default_sex, liveAnatomy?.isMale]
  );

  const defaultAnatomy = useMemo(
    () => getDefaultAvatarAnatomy(defaultSex),
    [defaultSex]
  );

  useEffect(() => {
    let mounted = true;
    const src = effectiveUrl;
    if (!src) {
      setLoadedEntry({ url: '', img: null, done: true });
      return;
    }
    if (loadedOnboardingImageCache.has(src)) {
      setLoadedEntry({ url: src, img: loadedOnboardingImageCache.get(src), done: true });
      return;
    }
    setLoadedEntry({ url: src, img: null, done: false });
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedOnboardingImageCache.set(src, img);
      if (mounted) {
        setLoadedEntry({ url: src, img, done: true });
      }
    };
    img.onerror = () => {
      if (mounted) {
        setLoadedEntry({ url: src, img: null, done: true });
      }
    };
    img.src = src;
    return () => {
      mounted = false;
    };
  }, [effectiveUrl]);

  const dynamicClosetFit = useMemo(() => {
    if (avatarFit?.default_viewbox) return null;
    if (!loadedImg && !imgDone) return null;
    return fitClosetGarmentToDefaultAvatar(garment, loadedImg, roleKey, defaultSex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [avatarFit, garment, loadedImg, imgDone, roleKey, defaultSex, redrawCounter]);

  const prefittedMaskedSource = useMemo(() => {
    if (!avatarFit?.default_viewbox || !loadedImg || typeof document === 'undefined') return null;
    if (!['top', 'mid_layer', 'outerwear', 'dress', 'full_body'].includes(roleKey)) return null;
    const nw = loadedImg.naturalWidth || loadedImg.width || 0;
    const nh = loadedImg.naturalHeight || loadedImg.height || 0;
    if (nw < 24 || nh < 24) return null;
    try {
      const c = document.createElement('canvas');
      c.width = nw;
      c.height = nh;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(loadedImg, 0, 0, nw, nh);
      const imgData = ctx.getImageData(0, 0, nw, nh);
      const slotForOpening = roleKey === 'full_body' ? 'dress' : roleKey === 'mid_layer' ? 'outerwear' : roleKey;
      const garmentText2d = `${garment?.title || ''} ${garment?.name || ''} ${garment?.caption || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.category || ''} ${garment?.neckline || ''}`;
      const collarStyle2d =
        garment?.garment_anatomy?.closure_style === 'open_front'
          ? 'open_front'
          : (garment?.neckline || garment?.garment_anatomy?.neckline);
      const opening = detectGarmentInteriorOpening(imgData.data, nw, nh, {
        rawSlot: slotForOpening,
        garmentText: garmentText2d,
        collarStyle: collarStyle2d,
        allowGeometricFallback: true,
      });
      const backCanvas = opening?.isFullHeightOpenFront
        ? buildOpenFrontBackPanelCanvas(loadedImg, opening)
        : (opening?.hasInteriorOpening
            ? buildCollarBackPanelCanvas(loadedImg, opening)
            : null);
      if (opening?.hasInteriorOpening && applyInteriorOpeningAlphaMask(c, opening, 1.5)) {
        return { frontCanvas: c, backCanvas };
      }
      if (backCanvas) {
        return { frontCanvas: loadedImg, backCanvas };
      }
    } catch {
      // Fallback to unmasked loadedImg on CORS/tainted canvas errors
    }
    return null;
  }, [avatarFit?.default_viewbox, loadedImg, roleKey, garment]);

  const activeAvatarFit = avatarFit?.default_viewbox
    ? avatarFit
    : dynamicClosetFit?.avatarFit || null;

  const activeImageSource = avatarFit?.default_viewbox
    ? (prefittedMaskedSource?.frontCanvas || loadedImg)
    : dynamicClosetFit?.imageSource || loadedImg;

  const activeBackImageSource = avatarFit?.default_viewbox
    ? (prefittedMaskedSource?.backCanvas || null)
    : (dynamicClosetFit?.backImageSource || null);

  const layerRenderSig = useMemo(
    () => `${roleKey}:${garment?.id || ''}:${effectiveUrl || ''}:${activeAvatarFit?.fit_mode || ''}:${Math.round(liveAnatomy?.wShoulders || 0)}:${Math.round(liveAnatomy?.wWaist || 0)}:${Math.round(liveAnatomy?.wHip || 0)}:${hasOuterwear ? 1 : 0}:${hasSleevedOuterwear ? 1 : 0}`,
    [roleKey, garment?.id, effectiveUrl, activeAvatarFit?.fit_mode, liveAnatomy?.wShoulders, liveAnatomy?.wWaist, liveAnatomy?.wHip, hasOuterwear, hasSleevedOuterwear]
  );

  const durableSourceDataUrl = avatarFit?.default_viewbox ? null : (dynamicClosetFit?.dataUrl || null);
  const [durableImgEntry, setDurableImgEntry] = useState({ url: '', img: null });
  useEffect(() => {
    if (!durableSourceDataUrl || typeof Image === 'undefined') {
      setDurableImgEntry({ url: '', img: null });
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setDurableImgEntry({ url: durableSourceDataUrl, img });
    };
    img.src = durableSourceDataUrl;
    return () => {
      cancelled = true;
    };
  }, [durableSourceDataUrl]);

  const drawableSource =
    (durableSourceDataUrl && durableImgEntry.url === durableSourceDataUrl && durableImgEntry.img)
      ? durableImgEntry.img
      : activeImageSource;

  const layerEaseMultiplier = useMemo(() => {
    const isWarmOuterVest = roleKey === 'outerwear' && isSleevelessVestGarment(garment);
    if (tightOverLooseConflict && !isWarmOuterVest) {
      const innerRole = tightOverLooseConflict.inner_role || 'top';
      const outerRole = tightOverLooseConflict.outer_role || 'outerwear';
      if (roleKey === innerRole) return 1.09;
      if (roleKey === outerRole) return 0.96;
    }
    if (roleKey === 'outerwear') return isWarmOuterVest ? 1.04 : 1.02;
    if (roleKey === 'mid_layer') return 1.01;
    return 1.0;
  }, [roleKey, garment, tightOverLooseConflict]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !drawableSource || !activeAvatarFit?.default_viewbox) return;
    if (canvas.width < 10 || canvas.height < 10) return;
    let ctx = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const SCALE = thumbnailMode ? 1 : 3; // 200x450 for grid thumbnails (9x less RAM) vs 600x1350 supersampled
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const backCanvas = thumbnailMode ? null : backCanvasRef.current;
    let backCtx = null;
    if (backCanvas) {
      try {
        backCtx = backCanvas.getContext('2d');
      } catch {
        backCtx = null;
      }
      if (backCtx) backCtx.clearRect(0, 0, backCanvas.width, backCanvas.height);
    }
    const backNatW = activeBackImageSource?.naturalWidth || activeBackImageSource?.width || 0;
    const backNatH = activeBackImageSource?.naturalHeight || activeBackImageSource?.height || 0;
    const drawBack = Boolean(backCtx && activeBackImageSource && backNatW > 0 && backNatH > 0);

    const vb = activeAvatarFit.default_viewbox;
    const natW = drawableSource.naturalWidth || drawableSource.width || 1;
    const natH = drawableSource.naturalHeight || drawableSource.height || 1;
    const SLICES = 56;

    for (let i = 0; i < SLICES; i++) {
      const t0 = i / SLICES;
      const t1 = (i + 1) / SLICES;

      const sy = t0 * natH;
      const sh = Math.max(1, (t1 - t0) * natH);

      const y0Top = vb.y + t0 * vb.height;
      const y0Bot = vb.y + t1 * vb.height;
      const y0Mid = 0.5 * (y0Top + y0Bot);

      const pTop = warpDefaultAvatarPoint(100, y0Top, defaultAnatomy, liveAnatomy);
      const pBot = warpDefaultAvatarPoint(100, y0Bot, defaultAnatomy, liveAnatomy);

      let yWidthAnchor = y0Mid;
      if (activeAvatarFit.fit_mode === 'photo_contour') {
        if (
          roleKey === 'top' ||
          roleKey === 'mid_layer' ||
          roleKey === 'outerwear' ||
          roleKey === 'dress' ||
          roleKey === 'full_body'
        ) {
          yWidthAnchor = Math.min(y0Mid, defaultAnatomy.yShoulders);
        } else if (roleKey === 'bottom') {
          yWidthAnchor = Math.min(y0Mid, defaultAnatomy.yHip);
        }
      }

      const pLeftAnchor = warpDefaultAvatarPoint(vb.x, yWidthAnchor, defaultAnatomy, liveAnatomy);
      const pRightAnchor = warpDefaultAvatarPoint(
        vb.x + vb.width,
        yWidthAnchor,
        defaultAnatomy,
        liveAnatomy
      );
      const pLeftLocal = warpDefaultAvatarPoint(vb.x, y0Mid, defaultAnatomy, liveAnatomy);
      const pRightLocal = warpDefaultAvatarPoint(
        vb.x + vb.width,
        y0Mid,
        defaultAnatomy,
        liveAnatomy
      );

      const anchorCenter = pLeftAnchor.centerX ?? 100;
      const localCenter = pLeftLocal.centerX ?? anchorCenter;
      const sliceCenter = pTop.centerX ?? anchorCenter;
      const halfSpanL =
        Math.max(anchorCenter - pLeftAnchor.x, localCenter - pLeftLocal.x) * layerEaseMultiplier;
      const halfSpanR =
        Math.max(pRightAnchor.x - anchorCenter, pRightLocal.x - localCenter) * layerEaseMultiplier;

      const xLeftLive = sliceCenter - halfSpanL;
      const widthLive = halfSpanL + halfSpanR;
      const yTopLive = pTop.y;
      const heightLive = Math.max(0.4, pBot.y - pTop.y);

      const dx = xLeftLive * SCALE;
      const dy = yTopLive * SCALE;
      const dw = widthLive * SCALE;
      const dh = heightLive * SCALE + 0.85; // sub-pixel overlap prevents slice seams

      if (drawBack) {
        const bSy = t0 * backNatH;
        const bSh = Math.max(1, (t1 - t0) * backNatH);
        backCtx.drawImage(activeBackImageSource, 0, bSy, backNatW, bSh, dx, dy, dw, dh);
      }

      if ((roleKey === 'top' || roleKey === 'mid_layer') && hasSleevedOuterwear && !tightOverLooseConflict) {
        // Clip the inner top / mid-layer slice to the central torso corridor across the FULL
        // vertical span (including below yHip!) so splayed flat-lay hoodie sleeves never pop
        // out below the outerwear as a horizontal gray square/wings across the thighs.
        let corridorHalf;
        if (y0Mid <= defaultAnatomy.yChest) {
          const tCorridor = Math.max(
            0,
            Math.min(
              1,
              (y0Mid - defaultAnatomy.yShoulders) /
                Math.max(1, defaultAnatomy.yChest - defaultAnatomy.yShoulders)
            )
          );
          corridorHalf = 15 + tCorridor * 7; // 15 SVG units at neck -> 22 at chest
        } else {
          const tLower = Math.max(
            0,
            Math.min(
              1,
              (y0Mid - defaultAnatomy.yChest) /
                Math.max(1, defaultAnatomy.yHip - defaultAnatomy.yChest)
            )
          );
          corridorHalf = 22 + tLower * 2; // 22 at chest -> 24 torso-only below hips (no sleeve wings)
        }
        const clipLeft = Math.max(xLeftLive, sliceCenter - corridorHalf);
        const clipRight = Math.min(xLeftLive + widthLive, sliceCenter + corridorHalf);
        if (clipRight > clipLeft) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(clipLeft * SCALE, dy, (clipRight - clipLeft) * SCALE, dh);
          ctx.clip();
          ctx.drawImage(drawableSource, 0, sy, natW, sh, dx, dy, dw, dh);
          ctx.restore();
        }
      } else {
        ctx.drawImage(drawableSource, 0, sy, natW, sh, dx, dy, dw, dh);
      }
    }

    // Verify the canvas actually painted opaque pixels (detects GPU-evicted offscreen canvas
    // after a second WebGL WebView opens/closes on Android) and bake a durable PNG data URL.
    let paintedOpaque = false;
    try {
      const sampleX = Math.max(0, Math.min(canvas.width - 1, Math.round((vb.x + vb.width * 0.5) * SCALE)));
      const sampleY0 = Math.max(0, Math.min(canvas.height - 1, Math.round(vb.y * SCALE)));
      const sampleH = Math.max(1, Math.min(canvas.height - sampleY0, Math.round(vb.height * SCALE)));
      const strip = ctx.getImageData(sampleX, sampleY0, 1, sampleH).data;
      for (let pi = 3; pi < strip.length; pi += 16) {
        if (strip[pi] > 15) {
          paintedOpaque = true;
          break;
        }
      }
    } catch {
      paintedOpaque = true;
    }

    if (!paintedOpaque && effectiveUrl && !recoveryAttemptedRef.current.has(effectiveUrl)) {
      recoveryAttemptedRef.current.add(effectiveUrl);
      evictFittedClosetGarmentCache(effectiveUrl);
      evictFittedClosetGarmentCache(garment?.id);
      setRedrawCounter((c) => c + 1);
      return;
    }

    try {
      const bakedUrl = canvas.toDataURL('image/png');
      if (typeof bakedUrl === 'string' && bakedUrl.startsWith('data:image/') && bakedUrl.length > 250) {
        setBakedLayerEntry((prev) => (prev.sig === layerRenderSig && prev.url === bakedUrl ? prev : { sig: layerRenderSig, url: bakedUrl }));
      }
    } catch {
      // Keep direct sibling <canvas> visible in tainted or JSDOM environments
    }
  }, [drawableSource, activeBackImageSource, activeAvatarFit, defaultAnatomy, liveAnatomy, layerEaseMultiplier, roleKey, hasOuterwear, hasSleevedOuterwear, tightOverLooseConflict, redrawCounter, effectiveUrl, garment?.id, layerRenderSig, thumbnailMode]);

  const fallbackBox = useMemo(() => {
    const vb = activeAvatarFit?.default_viewbox || { x: 55, y: 75, width: 90, height: 150 };
    const tl = warpDefaultAvatarPoint(vb.x, vb.y, defaultAnatomy, liveAnatomy);
    const br = warpDefaultAvatarPoint(
      vb.x + vb.width,
      vb.y + vb.height,
      defaultAnatomy,
      liveAnatomy
    );
    return {
      x: tl.x,
      y: tl.y,
      width: Math.max(10, br.x - tl.x),
      height: Math.max(10, br.y - tl.y),
    };
  }, [activeAvatarFit, defaultAnatomy, liveAnatomy]);

  const activeBakedUrl = bakedLayerEntry.sig === layerRenderSig ? bakedLayerEntry.url : null;
  const imgAlt = thumbnailMode ? '' : (altText || '');
  // Keep full 200x450 bitmap in thumbnailMode (never shrink to 1x1, which blanks redraws/focus paints).
  const canvasW = thumbnailMode ? 200 : 600;
  const canvasH = thumbnailMode ? 450 : 1350;

  return (
    <>
      {!thumbnailMode && activeBackImageSource && (
        <canvas
          ref={backCanvasRef}
          width={600}
          height={1350}
          aria-hidden="true"
          data-testid={`fitted-garment-back-layer-${roleKey}`}
          className="absolute inset-0 w-full h-full pointer-events-none block z-[0]"
        />
      )}
      <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.22 }}
      className={`absolute inset-0 w-full h-full drop-shadow-md ${zIndexClass} ${
        clickable ? 'cursor-pointer pointer-events-auto' : 'pointer-events-none'
      }`}
      onClick={clickable ? onClick : undefined}
      title={garment?.name || garment?.title || altText}
      data-testid={`fitted-garment-layer-${roleKey}`}
      data-fit-mode={activeAvatarFit?.fit_mode || 'onboarding_prefitted'}
    >
      {effectiveUrl && (
        <img
          src={effectiveUrl}
          alt={imgAlt}
          loading="lazy"
          className="sr-only pointer-events-none"
        />
      )}
      {/* Direct sibling canvas (NEVER inside <svg><foreignObject>) prevents Android WebView
          from evicting/blanking the 2D surface when a second WebGL 3D modal opens & closes. */}
      <canvas
        ref={canvasRef}
        width={canvasW}
        height={canvasH}
        aria-label={imgAlt || undefined}
        aria-hidden={!imgAlt || undefined}
        className={`absolute inset-0 w-full h-full pointer-events-none block ${activeBakedUrl ? 'opacity-0' : 'opacity-100'}`}
      />
      {activeBakedUrl && (
        <img
          src={activeBakedUrl}
          alt={imgAlt}
          data-testid={`fitted-garment-baked-${roleKey}`}
          className="absolute inset-0 w-full h-full pointer-events-none block"
          onError={() => {
            setBakedLayerEntry({ sig: '', url: null });
            if (effectiveUrl) evictFittedClosetGarmentCache(effectiveUrl);
            setRedrawCounter((c) => c + 1);
          }}
        />
      )}
      <svg
        viewBox="0 0 200 450"
        className="w-full h-full overflow-visible pointer-events-none"
        style={{ maxHeight: '100%' }}
      >
        {!drawableSource && effectiveUrl && (
          <image
            href={effectiveUrl}
            x={fallbackBox.x}
            y={fallbackBox.y}
            width={fallbackBox.width}
            height={fallbackBox.height}
            preserveAspectRatio="none"
          />
        )}
        {tightOverLooseConflict && roleKey === (tightOverLooseConflict.outer_role || 'outerwear') && (
          <g data-testid="layering-conflict-overlay-2d" className="pointer-events-none">
            <rect
              x={fallbackBox.x - 4}
              y={fallbackBox.y - 2}
              width={fallbackBox.width + 8}
              height={fallbackBox.height + 6}
              rx={10}
              fill="rgba(245, 158, 11, 0.14)"
              stroke="rgba(217, 119, 6, 0.85)"
              strokeWidth="1.8"
              strokeDasharray="4 3"
            />
            <path
              d={`M ${liveAnatomy.cx - liveAnatomy.shoulderHalf * 0.95} ${liveAnatomy.yChest + 8} Q ${liveAnatomy.cx - liveAnatomy.waistHalf * 0.92} ${(liveAnatomy.yChest + liveAnatomy.yWaist) / 2}, ${liveAnatomy.cx - liveAnatomy.hipHalf * 0.88} ${liveAnatomy.yWaist + 8}`}
              fill="none"
              stroke="rgba(225, 29, 72, 0.78)"
              strokeWidth="1.6"
              strokeDasharray="3 2"
            />
            <path
              d={`M ${liveAnatomy.cx + liveAnatomy.shoulderHalf * 0.95} ${liveAnatomy.yChest + 8} Q ${liveAnatomy.cx + liveAnatomy.waistHalf * 0.92} ${(liveAnatomy.yChest + liveAnatomy.yWaist) / 2}, ${liveAnatomy.cx + liveAnatomy.hipHalf * 0.88} ${liveAnatomy.yWaist + 8}`}
              fill="none"
              stroke="rgba(225, 29, 72, 0.78)"
              strokeWidth="1.6"
              strokeDasharray="3 2"
            />
          </g>
        )}
      </svg>
    </motion.div>
    </>
  );
}

/**
 * Interactive 2D Point-Cloud Fit Mesh overlay that visualizes the anatomical
 * vertices, triangulated mesh edges, and proportion scaling rings over the
 * avatar and fitted garments in real time.
 */
function PointCloudMeshOverlay({ garments = {}, liveAnatomy }) {
  const defaultSex = liveAnatomy?.isMale ? 'male' : 'female';
  const defaultBodyAnatomy = useMemo(
    () => getDefaultAvatarAnatomy(defaultSex),
    [defaultSex]
  );

  const warpedGarmentMeshes = useMemo(() => {
    const slots = ['dress', 'top', 'bottom', 'outerwear', 'shoes'];
    const list = [];

    slots.forEach((slot) => {
      const g = garments[slot];
      if (!g || (!g.url && !g.image_url)) return;
      const effUrl = resolveEffectiveGarmentUrl(g);
      const fit =
        resolveOnboardingAvatarFit(g) ||
        fitClosetGarmentToDefaultAvatar(
          g,
          loadedOnboardingImageCache.get(effUrl) || null,
          slot,
          defaultSex
        )?.avatarFit;
      const pc = fit?.point_cloud;
      if (!pc || !Array.isArray(pc.vertices) || pc.vertices.length === 0) return;

      const defAnat = getDefaultAvatarAnatomy(fit.default_sex || defaultSex);
      const easeMult = slot === 'outerwear' ? 1.02 : 1.0;

      const vertices = pc.vertices.map((v) => {
        const wVert = warpDefaultAvatarPoint(v.svg_x, v.svg_y, defAnat, liveAnatomy);
        let yWidthAnchor = v.svg_y;
        if (fit.fit_mode === 'photo_contour') {
          if (slot === 'top' || slot === 'outerwear' || slot === 'dress' || slot === 'full_body') {
            yWidthAnchor = Math.min(v.svg_y, defAnat.yShoulders);
          } else if (slot === 'bottom') {
            yWidthAnchor = Math.min(v.svg_y, defAnat.yHip);
          }
        }
        const wHoriz = warpDefaultAvatarPoint(v.svg_x, yWidthAnchor, defAnat, liveAnatomy);
        const wLocal = warpDefaultAvatarPoint(v.svg_x, v.svg_y, defAnat, liveAnatomy);
        const anchorCx = wHoriz.centerX ?? 100;
        const localCx = wLocal.centerX ?? anchorCx;
        const sliceCx = wVert.centerX ?? anchorCx;
        const anchorDelta = wHoriz.x - anchorCx;
        const localDelta = wLocal.x - localCx;
        const effDelta = Math.abs(localDelta) > Math.abs(anchorDelta) ? localDelta : anchorDelta;
        const xAdj = sliceCx + effDelta * easeMult;
        return {
          ...v,
          wx: xAdj,
          wy: wVert.y,
          scaleX: Math.max(wHoriz.scaleX, wLocal.scaleX),
          scaleY: wVert.scaleY,
        };
      });

      list.push({
        slot,
        vertices,
        triangles: pc.triangles || [],
      });
    });

    // If no garment with a point-cloud is currently worn, generate a live anatomical body mesh
    if (list.length === 0 && liveAnatomy) {
      const yLevels = [
        { y0: defaultBodyAnatomy.yShoulders, w0: defaultBodyAnatomy.wShoulders, zone: 'shoulders' },
        { y0: defaultBodyAnatomy.yChest, w0: defaultBodyAnatomy.wChest, zone: 'chest' },
        { y0: (defaultBodyAnatomy.yChest + defaultBodyAnatomy.yWaist) * 0.5, w0: (defaultBodyAnatomy.wChest + defaultBodyAnatomy.wWaist) * 0.5, zone: 'torso' },
        { y0: defaultBodyAnatomy.yWaist, w0: defaultBodyAnatomy.wWaist, zone: 'waist' },
        { y0: defaultBodyAnatomy.yHip, w0: defaultBodyAnatomy.wHip, zone: 'hips' },
        { y0: defaultBodyAnatomy.yCrotch, w0: defaultBodyAnatomy.wHip * 0.88, zone: 'crotch' },
        { y0: defaultBodyAnatomy.yKnees, w0: defaultBodyAnatomy.wOuterKnee, zone: 'knees' },
        { y0: defaultBodyAnatomy.yAnkles, w0: defaultBodyAnatomy.wOuterAnkle, zone: 'ankles' },
      ];
      const cols = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1];
      const vertices = [];
      const grid = [];

      yLevels.forEach((lvl) => {
        const rowIds = [];
        cols.forEach((cFrac, cIdx) => {
          const x0 = 100 + cFrac * lvl.w0;
          const w = warpDefaultAvatarPoint(x0, lvl.y0, defaultBodyAnatomy, liveAnatomy);
          const idx = vertices.length;
          vertices.push({
            wx: w.x,
            wy: w.y,
            zone: lvl.zone,
            is_edge: cIdx === 0 || cIdx === cols.length - 1,
            is_center: cIdx === 3,
            scaleX: w.scaleX,
          });
          rowIds.push(idx);
        });
        grid.push(rowIds);
      });

      const triangles = [];
      for (let r = 0; r < grid.length - 1; r++) {
        for (let c = 0; c < cols.length - 1; c++) {
          triangles.push([grid[r][c], grid[r][c + 1], grid[r + 1][c]]);
          triangles.push([grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]]);
        }
      }
      list.push({ slot: 'body', vertices, triangles });
    }

    return list;
  }, [garments, liveAnatomy, defaultSex, defaultBodyAnatomy]);

  const anatomyRings = useMemo(() => {
    if (!liveAnatomy || !defaultBodyAnatomy) return [];
    return [
      {
        id: 'shoulders',
        label: 'SH',
        y: liveAnatomy.yShoulders,
        w: liveAnatomy.wShoulders + 2.5,
        ratio: liveAnatomy.wShoulders / Math.max(1, defaultBodyAnatomy.wShoulders),
      },
      {
        id: 'chest',
        label: 'CH',
        y: liveAnatomy.yChest,
        w: liveAnatomy.wChest + 2.5,
        ratio: liveAnatomy.wChest / Math.max(1, defaultBodyAnatomy.wChest),
      },
      {
        id: 'waist',
        label: 'WA',
        y: liveAnatomy.yWaist,
        w: liveAnatomy.wWaist + 2.5,
        ratio: liveAnatomy.wWaist / Math.max(1, defaultBodyAnatomy.wWaist),
      },
      {
        id: 'hips',
        label: 'HP',
        y: liveAnatomy.yHip,
        w: liveAnatomy.wHip + 2.8,
        ratio: liveAnatomy.wHip / Math.max(1, defaultBodyAnatomy.wHip),
      },
      {
        id: 'knees',
        label: 'KN',
        y: liveAnatomy.yKnees,
        w: liveAnatomy.wOuterKnee + 2.5,
        ratio: liveAnatomy.wOuterKnee / Math.max(1, defaultBodyAnatomy.wOuterKnee),
      },
    ];
  }, [liveAnatomy, defaultBodyAnatomy]);

  return (
    <div
      className="absolute inset-0 w-full h-full pointer-events-none z-[45]"
      data-testid="avatar-point-cloud-mesh-overlay"
    >
      <svg
        viewBox="0 0 200 450"
        className="w-full h-full overflow-visible"
        style={{ maxHeight: '100%' }}
      >
        <defs>
          <linearGradient id="pointCloudMeshStroke" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.72" />
            <stop offset="50%" stopColor="#A7F3D0" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.75" />
          </linearGradient>
        </defs>

        {/* Triangulated Point-Cloud Wireframe & Nodes */}
        {warpedGarmentMeshes.map((mesh) => (
          <g key={mesh.slot}>
            {mesh.triangles.map((tri, idx) => {
              const a = mesh.vertices[tri[0]];
              const b = mesh.vertices[tri[1]];
              const c = mesh.vertices[tri[2]];
              if (!a || !b || !c) return null;
              return (
                <polygon
                  key={`${mesh.slot}-tri-${idx}`}
                  points={`${a.wx.toFixed(1)},${a.wy.toFixed(1)} ${b.wx.toFixed(1)},${b.wy.toFixed(1)} ${c.wx.toFixed(1)},${c.wy.toFixed(1)}`}
                  fill="rgba(56, 189, 248, 0.04)"
                  stroke="url(#pointCloudMeshStroke)"
                  strokeWidth="0.42"
                />
              );
            })}

            {mesh.vertices.map((v, idx) => (
              <circle
                key={`${mesh.slot}-pt-${idx}`}
                cx={v.wx}
                cy={v.wy}
                r={v.is_edge ? 1.35 : v.is_center ? 1.15 : 0.85}
                fill={v.is_edge ? '#F59E0B' : v.is_center ? '#34D399' : '#38BDF8'}
                fillOpacity={v.is_edge ? 0.95 : 0.82}
              />
            ))}
          </g>
        ))}

        {/* Anatomical Resizing Calibration Rings */}
        {anatomyRings.map((ring) => {
          const cx =
            typeof liveAnatomy?.centerXAtY === 'function'
              ? liveAnatomy.centerXAtY(ring.y)
              : 100;
          const xL = cx - ring.w;
          const xR = cx + ring.w;
          const pctStr = `${Math.round(ring.ratio * 100)}%`;
          return (
            <g key={ring.id}>
              <path
                d={`M ${xL.toFixed(1)},${ring.y.toFixed(1)} Q ${cx.toFixed(1)},${(ring.y + 3.5).toFixed(1)} ${xR.toFixed(1)},${ring.y.toFixed(1)}`}
                fill="none"
                stroke="#38BDF8"
                strokeWidth="0.75"
                strokeDasharray="2,1.5"
              />
              <circle cx={xL} cy={ring.y} r="1.6" fill="#38BDF8" />
              <circle cx={xR} cy={ring.y} r="1.6" fill="#38BDF8" />
              <rect
                x={xR + 2.5}
                y={ring.y - 4.2}
                width="22"
                height="8.2"
                rx="2.5"
                fill="#0F172A"
                fillOpacity="0.82"
              />
              <text
                x={xR + 13.5}
                y={ring.y + 1.5}
                textAnchor="middle"
                fill="#38BDF8"
                fontSize="4.6"
                fontWeight="700"
              >
                {ring.label} {pctStr}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function AvatarViewer2D({
  shapeParams = {},
  measurements: providedMeasurements,
  skinColor,
  hair,
  sex = 'female',
  outfitItems = {},
  onItemClick,
  bodyPhotoUrl,
  showPointCloudMesh = false,
  interactive = false,
  enable3DTryOn = true,
  useBodyPhoto = false,
  weather = null,
  occasion = 'daily',
  location = null,
  eventName = null,
  targetDate = null,
  closetItems = null,
  onReplaceItem = null,
  showAestheticNotice = true,
  onEvaluationChange = null,
  initialEvaluation = null,
  redrawTick = 0,
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [isDressingRoomOpen, setIsDressingRoomOpen] = useState(false);
  const [bandanaStyleOverride, setBandanaStyleOverride] = useState(null);
  const [, setOnboardingDatasetTick] = useState(0);

  useEffect(() => {
    if (cachedOnboardingById) return undefined;
    const onLoaded = () => setOnboardingDatasetTick((n) => n + 1);
    onboardingDatasetListeners.add(onLoaded);
    return () => { onboardingDatasetListeners.delete(onLoaded); };
  }, []);

  const effectiveSex = isMaleGender(sex) ? 'male' : 'female';
  const activeBodyPhotoUrl = useBodyPhoto && (bodyPhotoUrl || user?.body_photo_url)
    ? resolveMediaUrl(bodyPhotoUrl || user?.body_photo_url)
    : null;
  const rawSkinColor = (skinColor && skinColor.toLowerCase() !== '#9ca3af') ? skinColor : (user?.skin_tone || '#E0AC69');
  const activeSkinColor = rawSkinColor.toLowerCase() === '#9ca3af' ? '#E0AC69' : rawSkinColor;
  const activeHair = hair !== undefined ? hair : (user?.hair || {});

  // Normalize params between 0 and 1
  const params = useMemo(() => {
    const defaultParams = {
      tall: 0, short: 0, heavy: 0, thin: 0,
      busty: 0, waist_thick: 0, waist_thin: 0,
      hips_wide: 0, hips_narrow: 0,
      shoulders_wide: 0, shoulders_narrow: 0,
      arms_long: 0, arms_short: 0,
      legs_long: 0, legs_short: 0,
    };
    return { ...defaultParams, ...shapeParams };
  }, [shapeParams]);

  // Derive cm measurements for DynamicAvatar
  const computedMeasurements = useMemo(() => {
    const isMale = isMaleGender(sex);
    const baseH = isMale ? 178 : 168;
    const baseSh = isMale ? 44 : 38;
    const baseCh = isMale ? 98 : 88;
    const baseW = isMale ? 82 : 68;
    const baseHip = isMale ? 96 : 94;
    const baseFoot = isMale ? 27.0 : 24.5;

    const tall = params.tall || 0;
    const short = params.short || 0;
    const heavy = params.heavy || 0;
    const thin = params.thin || 0;

    const pm = providedMeasurements || user?.body_measurements || user?.measurements || {};

    return {
      height: Number(pm.height || pm.height_cm || pm.length) || (baseH + (tall * 15) - (short * 15)),
      shoulders: Number(pm.shoulders || pm.shoulders_cm || pm.shoulder) || (baseSh + (heavy * 4) - (thin * 3) + ((params.shoulders_wide || 0) * 6) - ((params.shoulders_narrow || 0) * 5)),
      chest: Number(pm.chest || pm.chest_cm || pm.bust) || (baseCh + ((params.busty || 0) * 10) + (heavy * 8) - (thin * 6)),
      waist: Number(pm.waist || pm.waist_cm) || (baseW + ((params.waist_thick || 0) * 10) - ((params.waist_thin || 0) * 8) + (heavy * 6)),
      hip: Number(pm.hips || pm.hip || pm.hips_cm) || (baseHip + ((params.hips_wide || 0) * 10) - ((params.hips_narrow || 0) * 8) + (heavy * 6)),
      armLength: Number(pm.arm_length || pm.armLength || pm.sleeve) || ((isMale ? 64 : 58) + (tall * 5) - (short * 5) + ((params.arms_long || 0) * 6) - ((params.arms_short || 0) * 6)),
      inseam: Number(pm.inseam || pm.inseam_cm || pm.leg_length) || ((isMale ? 82 : 76) + (tall * 8) - (short * 8) + ((params.legs_long || 0) * 8) - ((params.legs_short || 0) * 8)),
      footLength: Number(pm.foot_length || pm.footLength || pm.foot_length_cm) || baseFoot,
      gender: isMale ? 'male' : 'female'
    };
  }, [providedMeasurements, user, params, sex]);

  // Derive scales based on user shape parameters
  const scales = useMemo(() => {
    const heightFactor = 1 + (params.tall * 0.08) - (params.short * 0.08);
    const widthFactor = 1 + (params.heavy * 0.12) - (params.thin * 0.12);
    const chestFactor = 1 + (params.busty * 0.1);
    const waistFactor = 1 + (params.waist_thick * 0.12) - (params.waist_thin * 0.08);
    const hipsFactor = 1 + (params.hips_wide * 0.12) - (params.hips_narrow * 0.08);

    return {
      height: heightFactor,
      width: widthFactor,
      chest: chestFactor,
      waist: waistFactor,
      hips: hipsFactor,
    };
  }, [params]);

  // Determine outfit garment URLs and IDs via unified garmentStageNormalizer
  const { garments, garmentsFor3D } = useMemo(() => {
    const allClosetItems = (closetItems || closetStore.getSnapshot().items || []).filter(Boolean);
    return normalizeAvatarViewerGarments(outfitItems, allClosetItems);
  }, [outfitItems, closetItems]);

  const hasOuterwear = Boolean(garments.outerwear && garments.outerwear.url);
  const hasMidLayer = Boolean(garments.mid_layer && garments.mid_layer.url);
  const hasSleevedOuterwearShell = Boolean(hasOuterwear && !isSleevelessVestGarment(garments.outerwear));
  const hasSleevedMidLayer = Boolean(hasMidLayer && !isSleevelessVestGarment(garments.mid_layer));
  const hasSleevedOverTop = hasSleevedOuterwearShell || hasSleevedMidLayer;
  const hasClosedOverTop = Boolean(
    (garments.outerwear && isClosedOuterwear(garments.outerwear)) ||
      (garments.mid_layer && isClosedOuterwear(garments.mid_layer))
  );
  const evalClosetItems = useMemo(
    () => closetItems || closetStore.getSnapshot?.().items || [],
    [closetItems]
  );
  const aestheticEval = useOutfitEvaluation(garmentsFor3D, {
    weather,
    occasion,
    location,
    eventName,
    targetDate,
    closetItems: evalClosetItems,
    initialEvaluation,
  });

  useEffect(() => {
    onEvaluationChange?.(aestheticEval);
  }, [aestheticEval, onEvaluationChange]);

  const tightOverLooseConflict = aestheticEval?.tightOverLooseConflict || null;
  const headwear2DKind = useMemo(
    () => (garments.headwear ? classifyHeadwear2D(garments.headwear) : null),
    [garments.headwear]
  );
  const hasBandana2D = headwear2DKind === 'bandana' || headwear2DKind === 'headband';
  const effectiveBandanaStyle = hasBandana2D
    ? (bandanaStyleOverride || (headwear2DKind === 'headband' ? 'folded' : 'full'))
    : null;
  const headwearKey2D = `${garments.headwear?.id || ''}:${garments.headwear?.url || ''}`;
  const effectiveHeadwearUrl = useMemo(
    () => (garments.headwear ? (resolveEffectiveGarmentUrl(garments.headwear) || String(garments.headwear?.imageUrl || garments.headwear?.clean_image_url || '')) : ''),
    [garments.headwear]
  );
  const [loadedHeadwearEntry, setLoadedHeadwearEntry] = useState(() => ({
    url: effectiveHeadwearUrl || '',
    img: (effectiveHeadwearUrl && loadedOnboardingImageCache.get(effectiveHeadwearUrl)) || null,
  }));
  const loadedHeadwearImg = !effectiveHeadwearUrl
    ? null
    : loadedHeadwearEntry.url === effectiveHeadwearUrl
      ? loadedHeadwearEntry.img
      : (loadedOnboardingImageCache.get(effectiveHeadwearUrl) || null);

  useEffect(() => {
    setBandanaStyleOverride(null);
  }, [headwearKey2D]);

  useEffect(() => {
    if (!effectiveHeadwearUrl || typeof Image === 'undefined') {
      if (!effectiveHeadwearUrl) setLoadedHeadwearEntry({ url: '', img: null });
      return;
    }
    if (loadedOnboardingImageCache.has(effectiveHeadwearUrl)) {
      setLoadedHeadwearEntry({ url: effectiveHeadwearUrl, img: loadedOnboardingImageCache.get(effectiveHeadwearUrl) });
      return;
    }
    setLoadedHeadwearEntry({ url: effectiveHeadwearUrl, img: null });
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedOnboardingImageCache.set(effectiveHeadwearUrl, img);
      if (!cancelled) setLoadedHeadwearEntry({ url: effectiveHeadwearUrl, img });
    };
    img.onerror = () => {
      loadedOnboardingImageCache.set(effectiveHeadwearUrl, null);
      if (!cancelled) setLoadedHeadwearEntry({ url: effectiveHeadwearUrl, img: null });
    };
    img.src = effectiveHeadwearUrl;
    return () => {
      cancelled = true;
    };
  }, [effectiveHeadwearUrl]);

  const bottomTopo = useMemo(() => getBottomTopography(garments.bottom), [garments.bottom]);
  const dressTopo = useMemo(() => getDressTopography(garments.dress), [garments.dress]);
  const topTopo = useMemo(() => getTopTopography(garments.top, hasOuterwear || hasMidLayer), [garments.top, hasOuterwear, hasMidLayer]);
  const midLayerTopo = useMemo(() => getOuterwearTopography(garments.mid_layer), [garments.mid_layer]);
  const outerwearTopo = useMemo(() => getOuterwearTopography(garments.outerwear), [garments.outerwear]);

  const baseLiveAnatomy = useMemo(() => {
    return getFullAvatarAnatomy({
      height: computedMeasurements.height,
      shoulders: computedMeasurements.shoulders,
      chest: computedMeasurements.chest,
      waist: computedMeasurements.waist,
      hip: computedMeasurements.hip || computedMeasurements.hips,
      armLength: computedMeasurements.armLength || computedMeasurements.arm_length,
      inseam: computedMeasurements.inseam,
      footLength: computedMeasurements.footLength,
      gender: computedMeasurements.gender || sex,
    });
  }, [computedMeasurements, sex]);

  const [loadedBodyPhotoImg, setLoadedBodyPhotoImg] = useState(
    () => (activeBodyPhotoUrl && loadedOnboardingImageCache.get(activeBodyPhotoUrl)) || null
  );
  const [bodyPhotoError, setBodyPhotoError] = useState(false);

  useEffect(() => {
    let mounted = true;
    setBodyPhotoError(false);
    if (!activeBodyPhotoUrl) {
      setLoadedBodyPhotoImg(null);
      return;
    }
    if (loadedOnboardingImageCache.has(activeBodyPhotoUrl)) {
      setLoadedBodyPhotoImg(loadedOnboardingImageCache.get(activeBodyPhotoUrl));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedOnboardingImageCache.set(activeBodyPhotoUrl, img);
      if (mounted) {
        setLoadedBodyPhotoImg(img);
        setBodyPhotoError(false);
      }
    };
    img.onerror = () => {
      if (mounted) {
        setLoadedBodyPhotoImg(null);
        setBodyPhotoError(true);
      }
    };
    img.src = activeBodyPhotoUrl;
    return () => {
      mounted = false;
    };
  }, [activeBodyPhotoUrl]);

  const liveAnatomy = useMemo(() => {
    if (!activeBodyPhotoUrl || !loadedBodyPhotoImg) return baseLiveAnatomy;
    return extractBodyPhotoAnatomy(
      loadedBodyPhotoImg,
      baseLiveAnatomy,
      computedMeasurements.gender || sex
    );
  }, [activeBodyPhotoUrl, loadedBodyPhotoImg, baseLiveAnatomy, computedMeasurements.gender, sex]);

  const avatarGeometry = useMemo(() => {
    if (activeBodyPhotoUrl && liveAnatomy?.isPhotoExtracted) {
      return {
        yShoulders: liveAnatomy.yShoulders,
        wShoulders: liveAnatomy.wShoulders,
        shoulderYPercent: liveAnatomy.shoulderYPercent,
        shoulderWidthPercent: liveAnatomy.shoulderWidthPercent,
        isMale: liveAnatomy.isMale,
      };
    }
    return getAvatarGeometry({
      height: computedMeasurements.height,
      shoulders: computedMeasurements.shoulders,
      gender: computedMeasurements.gender || sex
    });
  }, [activeBodyPhotoUrl, liveAnatomy, computedMeasurements.height, computedMeasurements.shoulders, computedMeasurements.gender, sex]);

  const [garmentMetrics, setGarmentMetrics] = useState({});

  const handleMetricsReady = useCallback((slot, m) => {
    setGarmentMetrics(prev => {
      if (prev[slot] && prev[slot].shoulderYRatio === m.shoulderYRatio && prev[slot].aspectRatio === m.aspectRatio) {
        return prev;
      }
      return { ...prev, [slot]: m };
    });
  }, []);

  const renderGarment = (roleKey, altText, extraClasses = '', initial = {}, animate = {}, imgAlignClass = 'object-top', objectFitMode = 'contain') => {
    const garment = garments[roleKey];
    if (!garment || (!garment.url && !FITTED_AVATAR_SLOTS.has(roleKey))) return null;
    const clickable = onItemClick && garment.id;

    if (roleKey === 'headwear') {
      return (
        <FittedHeadwearOverlay
          key={`fitted-headwear-${garment.id || garment.url || garment.name}`}
          garment={garment}
          liveAnatomy={liveAnatomy}
          alt={altText}
          title={garment.name || altText}
          animateMotion={{ initial, animate }}
          bandanaStyle={effectiveBandanaStyle}
          onClick={clickable ? (e) => { e.stopPropagation(); onItemClick(garment.id); } : undefined}
        />
      );
    }

    // 1. All Clothing & Footwear Slots on 2D Avatar AND Real Full-Body Photo Avatar:
    //    Uses pre-fitted onboarding `avatar_fit` when present, or dynamically fits
    //    any user closet item via `fitClosetGarmentToDefaultAvatar` (Hybrid Real-Photo
    //    Alpha-Contour Warping + Cubic-Bezier Silhouette & Fabric Texture Reconstruction)
    //    followed by 56-slice anatomical warping to `liveAnatomy` (either parametric
    //    measurements or full-body photo extracted anatomy).
    const onboardingFit = resolveOnboardingAvatarFit(garment);
    if ((onboardingFit && onboardingFit.default_viewbox) || FITTED_AVATAR_SLOTS.has(roleKey)) {
      const zMatch = extraClasses.match(/\bz-\[\d+\]/);
      const zIndexClass = zMatch ? zMatch[0] : (roleKey === 'outerwear' ? 'z-[30]' : roleKey === 'mid_layer' ? 'z-[25]' : roleKey === 'bottom' ? 'z-[14]' : roleKey === 'shoes' ? 'z-[10]' : 'z-[20]');
      const layerHasOuter = roleKey === 'top' ? (hasOuterwear || hasMidLayer) : roleKey === 'mid_layer' ? hasOuterwear : false;
      const layerHasSleevedOuter = roleKey === 'top' ? hasSleevedOverTop : roleKey === 'mid_layer' ? hasSleevedOuterwearShell : false;
      return (
        <FittedGarmentLayer
          key={`fitted-${roleKey}-${garment.id || garment.url || garment.name}`}
          garment={garment}
          avatarFit={onboardingFit}
          liveAnatomy={liveAnatomy}
          roleKey={roleKey}
          hasOuterwear={layerHasOuter}
          hasSleevedOuterwear={layerHasSleevedOuter}
          tightOverLooseConflict={tightOverLooseConflict}
          clickable={Boolean(clickable)}
          onClick={clickable ? (e) => { e.stopPropagation(); onItemClick(garment.id); } : undefined}
          zIndexClass={zIndexClass}
          altText={altText}
          redrawTick={redrawTick}
        />
      );
    }

    // 2. Accessories Overlay (headwear, glasses, earrings, scarf, belt, watch, gloves, etc.)
    const garmentText = `${garment.name || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''}`;
    const isStrapless = /\b(strapless|tube\s*top|bandeau|off[\s-_]*shoulder)\b/i.test(garmentText);
    const isShoulderAnchored = (roleKey === 'top' || roleKey === 'outerwear' || roleKey === 'dress') && !isStrapless;

    let dynamicStyle = undefined;
    let effectiveInitial = initial;
    let effectiveAnimate = animate;
    let effectiveClasses = extraClasses;

    if (isShoulderAnchored) {
      const isSleevelessVest = isSleevelessVestText(garmentText);

      const defaultMetrics = {
        top: { shoulderYRatio: 0.13, shoulderCenterXRatio: 0.50, shoulderWidthRatio: 0.60, aspectRatio: 1.25 },
        outerwear: isSleevelessVest
          ? { shoulderYRatio: 0.08, shoulderCenterXRatio: 0.50, shoulderWidthRatio: 0.78, aspectRatio: 0.85 }
          : { shoulderYRatio: 0.136, shoulderCenterXRatio: 0.50, shoulderWidthRatio: 0.51, aspectRatio: 1.45 },
        dress: { shoulderYRatio: 0.12, shoulderCenterXRatio: 0.50, shoulderWidthRatio: 0.58, aspectRatio: 0.85 }
      };

      const rawM = garmentMetrics[roleKey] || trimmedImageMetricsCache.get(garment.url) || defaultMetrics[roleKey] || defaultMetrics.top;
      const m = isSleevelessVest
        ? { ...rawM, shoulderWidthRatio: Math.max(0.76, rawM.shoulderWidthRatio || 0.78) }
        : rawM;

      // Sleeveless vests have no outward sleeves — keep them snug to torso width instead of inflating to jacket span.
      const spanMultiplier = isSleevelessVest ? 1.02 : (roleKey === 'outerwear' ? 1.09 : 1.03);
      const targetSpan = avatarGeometry.shoulderWidthPercent * spanMultiplier;

      const minW = isSleevelessVest ? 42 : 52;
      const maxW = isSleevelessVest ? 58 : 96;
      const renderedWidth = Math.max(minW, Math.min(maxW, targetSpan / Math.max(0.3, m.shoulderWidthRatio)));

      // In aspect-[1/2] container, H_rendered = W_rendered / aspectRatio * 0.5
      const renderedHeight = (renderedWidth / Math.max(0.35, m.aspectRatio)) * 0.5;

      // Shoulder offset in % of container height
      const shoulderOffsetY = m.shoulderYRatio * renderedHeight;

      // Align garment shoulder line with avatar shoulder line:
      const dynamicTop = avatarGeometry.shoulderYPercent - shoulderOffsetY;

      // Shoulder horizontal center offset:
      const translateX = -m.shoulderCenterXRatio * 100;

      dynamicStyle = {
        top: `${dynamicTop.toFixed(2)}%`,
        left: '50%',
        width: `${renderedWidth.toFixed(2)}%`,
        height: `${renderedHeight.toFixed(2)}%`
      };

      // Strip hard-coded top-*, left-*, w-*, h-* classes, keep z-index and shadows
      effectiveClasses = extraClasses
        .replace(/\btop-\[[^\]]+\]/g, '')
        .replace(/\bleft-\S+/g, '')
        .replace(/\bw-\[[^\]]+\]/g, '')
        .replace(/\bh-\[[^\]]+\]/g, '')
        .trim();

      effectiveInitial = {
        ...initial,
        x: `${translateX.toFixed(2)}%`
      };
      effectiveAnimate = {
        ...animate,
        x: `${translateX.toFixed(2)}%`
      };
    } else if (liveAnatomy) {
      const H = liveAnatomy.viewBoxHeight || 450;
      const W = 200;
      const headH = Math.max(24, (liveAnatomy.yChin || 100) - (liveAnatomy.yHeadTop || 52));
      const headW = Number.isFinite(liveAnatomy.headW) && liveAnatomy.headW > 10
        ? liveAnatomy.headW
        : headH * (liveAnatomy.isMale ? 0.695 : 0.675);
      const cx = typeof liveAnatomy.centerXAtY === 'function' ? liveAnatomy.centerXAtY(liveAnatomy.yWaist) : (liveAnatomy.X0 || 100);
      const leftPct = `${((cx / W) * 100).toFixed(2)}%`;
      const glassesMetricKey = roleKey === 'glasses' && garment?.url ? `eyewear_lvl::${garment.url}` : garment?.url;
      const mRole = garmentMetrics[roleKey] || (glassesMetricKey && trimmedImageMetricsCache.get(glassesMetricKey)) || null;
      const imgAspect = Number.isFinite(mRole?.aspectRatio) && mRole.aspectRatio > 0.15 ? mRole.aspectRatio : null;
      const aspectRatioToHPct = (wPct, ar) => (wPct / ar) * (W / H);

      if (roleKey === 'headwear') {
        const hw = fitHeadwearForAvatar2D(garment, loadedHeadwearImg, liveAnatomy, { bandanaStyle: effectiveBandanaStyle });
        dynamicStyle = {
          top: hw.box.topPct,
          left: hw.box.leftPct,
          width: hw.box.widthPct,
          height: hw.box.heightPct,
        };
      } else if (roleKey === 'glasses') {
        // Calibrated directly to canonical avatar eye rows (female y=80.5 -> 0.515, male y=70.0 -> 0.48)
        const yEyes = (liveAnatomy.yHeadTop || 52) + headH * (liveAnatomy.isMale ? 0.48 : 0.515);
        const wGlassesPct = Math.max(11.5, Math.min(23.5, ((headW * (liveAnatomy.isMale ? 1.00 : 0.96)) / W) * 100));
        const effAr = imgAspect || 2.5;
        const boxH = Math.max(2.6, Math.min(5.6, aspectRatioToHPct(wGlassesPct, effAr)));
        const cyRatio = Number.isFinite(mRole?.centerYRatio) ? Math.max(0.32, Math.min(0.68, mRole.centerYRatio)) : 0.5;
        const cxRatio = Number.isFinite(mRole?.centerXRatio) ? Math.max(0.35, Math.min(0.65, mRole.centerXRatio)) : 0.5;
        const leftGlassesPct = ((cx / W) * 100) + (0.5 - cxRatio) * wGlassesPct;
        dynamicStyle = {
          top: `${(((yEyes / H) * 100) - boxH * cyRatio).toFixed(2)}%`,
          left: `${leftGlassesPct.toFixed(2)}%`,
          width: `${wGlassesPct.toFixed(2)}%`,
          height: `${boxH.toFixed(2)}%`,
        };
      } else if (roleKey === 'earrings') {
        const yEars = (liveAnatomy.yHeadTop || 52) + headH * 0.58;
        const wEarsPct = Math.max(14, Math.min(32, ((headW * 1.18) / W) * 100));
        const effAr = imgAspect || 1.25;
        const boxH = Math.max(3.5, Math.min(9.5, aspectRatioToHPct(wEarsPct, effAr)));
        dynamicStyle = {
          top: `${(((yEars / H) * 100) - boxH * 0.25).toFixed(2)}%`,
          left: leftPct,
          width: `${wEarsPct.toFixed(2)}%`,
          height: `${boxH.toFixed(2)}%`,
        };
      } else if (roleKey === 'scarf' || roleKey === 'accessory') {
        const yNeckTop = (liveAnatomy.yChin || 100) - 2.0;
        const shoulderSpanPct = (((liveAnatomy.wShoulders || 38) * 2) / W) * 100;
        const baseMult = roleKey === 'scarf' ? 0.88 : 0.78;
        const wMult = imgAspect
          ? Math.max(0.72, Math.min(1.05, baseMult * (imgAspect > 1.0 ? 1.08 : 0.94)))
          : baseMult;
        const wScarfPct = Math.max(0.72 * shoulderSpanPct, Math.min(1.05 * shoulderSpanPct, shoulderSpanPct * wMult));
        const hScarfPct = imgAspect
          ? Math.max(10, Math.min(28, aspectRatioToHPct(wScarfPct, imgAspect)))
          : (roleKey === 'scarf' ? 19 : 15);
        dynamicStyle = {
          top: `${((yNeckTop / H) * 100).toFixed(2)}%`,
          left: leftPct,
          width: `${wScarfPct.toFixed(2)}%`,
          height: `${hScarfPct.toFixed(2)}%`,
        };
      } else if (roleKey === 'belt') {
        const yBelt = (liveAnatomy.yWaist || 182) + ((liveAnatomy.yHip || 226) - (liveAnatomy.yWaist || 182)) * 0.18;
        const wBeltPct = Math.max(24, Math.min(56, (((liveAnatomy.wWaist || 28) * 2 + 6) / W) * 100));
        const effAr = imgAspect || 3.4;
        const hBeltPct = Math.max(2.6, Math.min(6.5, aspectRatioToHPct(wBeltPct, effAr)));
        dynamicStyle = {
          top: `${(((yBelt / H) * 100) - hBeltPct * 0.5).toFixed(2)}%`,
          left: leftPct,
          width: `${wBeltPct.toFixed(2)}%`,
          height: `${hBeltPct.toFixed(2)}%`,
        };
      } else if (roleKey === 'watch') {
        const yWr = liveAnatomy.yWrist || 231;
        const wWrIn = liveAnatomy.wWristIn || 48;
        const wWrOut = liveAnatomy.wWristOut || 58;
        const xWr = cx + 0.5 * (wWrIn + wWrOut);
        const wristThickness = Math.max(4, Math.abs(wWrOut - wWrIn));
        const wWatchPct = Math.max(6.5, Math.min(9.5, ((wristThickness * 1.35) / W) * 100));
        const effAr = imgAspect || 0.75;
        const hWatchPct = Math.max(2.6, Math.min(6.0, aspectRatioToHPct(wWatchPct, effAr)));
        dynamicStyle = {
          top: `${(((yWr / H) * 100) - hWatchPct * 0.5).toFixed(2)}%`,
          left: `${((xWr / W) * 100).toFixed(2)}%`,
          width: `${wWatchPct.toFixed(2)}%`,
          height: `${hWatchPct.toFixed(2)}%`,
        };
      } else if (roleKey === 'gloves') {
        const yWr = (liveAnatomy.yWrist || 231) - 2.0;
        const yHand = (liveAnatomy.yHandTip || 258) + 4.0;
        const wGlovesPct = Math.max(54, Math.min(76, (((liveAnatomy.wWristOut || 58) * 2 + 10) / W) * 100));
        dynamicStyle = {
          top: `${((yWr / H) * 100).toFixed(2)}%`,
          left: leftPct,
          width: `${wGlovesPct.toFixed(2)}%`,
          height: `${Math.max(6.5, ((yHand - yWr) / H) * 100).toFixed(2)}%`,
        };
      }

      if (dynamicStyle) {
        effectiveClasses = extraClasses
          .replace(/\btop-\[[^\]]+\]/g, '')
          .replace(/\bleft-\S+/g, '')
          .replace(/\bw-\[[^\]]+\]/g, '')
          .replace(/\bh-\[[^\]]+\]/g, '')
          .replace(/\baspect-square\b/g, '')
          .trim();
      }
    }

    return (
      <motion.div
        initial={effectiveInitial}
        animate={effectiveAnimate}
        style={dynamicStyle}
        className={`absolute drop-shadow-md ${effectiveClasses} ${clickable ? 'cursor-pointer hover:scale-[1.02] transition-transform pointer-events-auto' : 'pointer-events-none'}`}
        onClick={clickable ? (e) => { e.stopPropagation(); onItemClick(garment.id); } : undefined}
        title={garment.name || altText}
      >
        <AutoTrimmedGarmentImage
          src={garment.url}
          placeholder={garment.placeholder}
          alt={altText}
          objectFitMode={objectFitMode}
          imgAlignClass={imgAlignClass}
          autoLevelEyewear={roleKey === 'glasses'}
          onMetricsReady={(metrics) => handleMetricsReady(roleKey, metrics)}
        />
      </motion.div>
    );
  };

  const renderBagOverlay = () => {
    const bag = garments.bag;
    if (!bag || !bag.url) return null;
    const bagText = `${bag.name || ''} ${bag.title || ''} ${bag.sub_category || ''} ${bag.item_type || ''} ${bag.category || ''} ${bag.caption || ''}`.toLowerCase();
    const isClutch = /(?:clutch|pouch|wallet|evening|wristlet|minaudi[eè]re|קלאץ|ארנק|תיק ערב)/i.test(bagText);
    const isLargeBag = /(?:tote|shopper|beach|backpack|rucksack|weekender|duffel|duffle|basket|carryall|טוט|שופר|תיק גב|תרמיל|תיק ים|תיק סל)/i.test(bagText);
    const bagMetrics = garmentMetrics.bag || trimmedImageMetricsCache.get(bag.url) || null;
    const bagAspect = Number.isFinite(bagMetrics?.aspectRatio) && bagMetrics.aspectRatio > 0.25 ? bagMetrics.aspectRatio : (isClutch ? 1.55 : isLargeBag ? 0.92 : 1.05);

    const W = 200;
    const H = liveAnatomy?.viewBoxHeight || 450;
    const baseShoulderW = liveAnatomy?.isMale ? 44 : 37.6;
    const shoulderRatio = liveAnatomy?.wShoulders
      ? Math.max(0.92, Math.min(1.08, liveAnatomy.wShoulders / baseShoulderW))
      : 1.0;

    const minW = isClutch ? 16 : isLargeBag ? 30 : 24;
    const maxW = isClutch ? 22 : isLargeBag ? 36 : 30;
    const baseW = isClutch ? 19 : isLargeBag ? 33 : 27;
    const widthPct = Math.max(minW, Math.min(maxW, baseW * shoulderRatio));
    const heightPct = Math.max(9.5, Math.min(28, (widthPct / bagAspect) * (W / H)));

    const cx = typeof liveAnatomy?.centerXAtY === 'function'
      ? liveAnatomy.centerXAtY(liveAnatomy?.yHip || 226)
      : (liveAnatomy?.X0 || 100);
    const xHandOut = cx + (liveAnatomy?.wWristOut || 58);
    const yWr = liveAnatomy?.yWrist || 231;
    const yHand = liveAnatomy?.yHandTip || 258;
    const leftAnchorPct = Math.max(62, Math.min(96 - widthPct, ((xHandOut / W) * 100) - widthPct * 0.32));
    const topAnchorPct = isClutch
      ? ((yHand / H) * 100) - heightPct * 0.55
      : ((yWr / H) * 100) - heightPct * 0.10;

    return (
      <motion.div
        initial={{ opacity: 0, x: 10 }}
        animate={{ opacity: 1, x: 0 }}
        style={{
          top: `${topAnchorPct.toFixed(2)}%`,
          left: `${leftAnchorPct.toFixed(2)}%`,
          width: `${widthPct.toFixed(2)}%`,
          height: `${heightPct.toFixed(2)}%`,
        }}
        className={`absolute z-[35] drop-shadow-md ${onItemClick && bag.id ? 'cursor-pointer hover:scale-[1.02] transition-transform' : 'pointer-events-none'}`}
        onClick={onItemClick && bag.id ? (e) => { e.stopPropagation(); onItemClick(bag.id); } : undefined}
        title={bag.name || t('taxonomy.sub_category.bag', { defaultValue: 'Bag' })}
      >
        <AutoTrimmedGarmentImage
          src={bag.url}
          placeholder={bag.placeholder}
          alt={t('taxonomy.sub_category.bag', { defaultValue: 'Bag' })}
          objectFitMode="contain"
          onMetricsReady={(metrics) => handleMetricsReady('bag', metrics)}
        />
      </motion.div>
    );
  };

  return (
    <div className="relative w-full h-full max-h-full overflow-hidden flex items-center justify-center p-0 shadow-inner group">
      {/* 2D Dynamic Bezier SVG Avatar or Real Body Photo Container */}
      <div className="relative h-full w-auto aspect-[200/450] max-h-full max-w-full flex items-center justify-center mx-auto transition-all duration-500">
        {activeBodyPhotoUrl && !bodyPhotoError ? (
          <div className="relative w-full h-full flex items-center justify-center">
            <img
              src={activeBodyPhotoUrl}
              alt={t('profile.bodyPhoto', { defaultValue: 'Full-body photo' })}
              className="w-full h-full object-contain rounded-xl drop-shadow-md"
              onError={() => { setBodyPhotoError(true); }}
            />
            {/* Render Try-On Garments & Accessories on top of real body photo */}
            {renderGarment('headwear', t('taxonomy.categories.headwear', { defaultValue: 'Headwear' }), 'top-[7.5%] left-1/2 w-[19%] z-[50]', { opacity: 0, y: -10, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-bottom', 'contain')}
            {renderGarment('glasses', t('taxonomy.categories.glasses', { defaultValue: 'Glasses' }), 'top-[14%] left-1/2 w-[20%] h-[5%] z-[48]', { opacity: 0, x: "-50%" }, { opacity: 1, x: "-50%" }, 'object-center', 'contain')}
            {renderGarment('earrings', t('taxonomy.sub_category.earrings', { defaultValue: 'Earrings' }), 'top-[15%] left-1/2 w-[34%] h-[7.5%] z-[46]', { opacity: 0, x: "-50%" }, { opacity: 1, x: "-50%" }, 'object-center', 'contain')}
            {renderGarment('scarf', t('taxonomy.sub_category.scarves_and_wraps', { defaultValue: 'Scarf' }), 'top-[17.0%] left-1/2 w-[32%] h-[20%] z-[36]', { opacity: 0, y: -5, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-top', 'contain')}
            {renderGarment('accessory', t('taxonomy.categories.accessory', { defaultValue: 'Accessory' }), 'top-[17.5%] left-1/2 w-[30%] aspect-square z-[35]', { opacity: 0, x: "-50%" }, { opacity: 1, x: "-50%" }, 'object-top', 'contain')}

            {renderGarment('socks', t('taxonomy.sub_category.socks', { defaultValue: 'Legwear' }), 'top-[42%] left-1/2 w-[56%] h-[54%] z-[8]', { opacity: 0, scale: 0.98, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, 'object-bottom', 'contain')}
            {renderGarment('garter', t('taxonomy.sub_category.garter_belts', { defaultValue: 'Garter' }), 'top-[40%] left-1/2 w-[58%] h-[28%] z-[12]', { opacity: 0, scale: 0.96, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, 'object-top', 'contain')}

            {garments.dress && garments.dress.url ? (
              renderGarment('dress', t('taxonomy.categories.dress', { defaultValue: 'Dress' }), dressTopo.classes, { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, dressTopo.align, 'contain')
            ) : (
              <>
                {(!hasClosedOverTop || Boolean(tightOverLooseConflict)) && renderGarment('top', labelForRole('top', t, garments.top), topTopo.classes, { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%", scaleX: scales.chest / scales.width }, topTopo.align, 'contain')}
                {renderGarment('bottom', t('taxonomy.categories.bottom', { defaultValue: 'Bottom' }), bottomTopo.classes, { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%", scaleX: scales.hips / scales.width }, bottomTopo.align, 'contain')}
              </>
            )}

            {renderGarment('belt', t('taxonomy.categories.belt', { defaultValue: 'Belt' }), 'top-[40.2%] left-1/2 w-[58%] h-[4.5%] z-[25]', { opacity: 0, y: 5, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-center', 'contain')}
            {renderGarment('mid_layer', labelForRole('mid_layer', t, garments.mid_layer), midLayerTopo.classes.replace('z-[30]', 'z-[25]'), { opacity: 0, scale: 0.96, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, midLayerTopo.align, 'contain')}
            {renderGarment('outerwear', labelForRole('outerwear', t, garments.outerwear), outerwearTopo.classes, { opacity: 0, scale: 0.96, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, outerwearTopo.align, 'contain')}
            {renderGarment('gloves', t('taxonomy.sub_category.gloves', { defaultValue: 'Gloves' }), 'top-[52%] left-1/2 w-[62%] h-[11%] z-[35] drop-shadow-md', { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, 'object-center', 'contain')}
            {renderGarment('watch', t('taxonomy.sub_category.watches', { defaultValue: 'Watch' }), 'top-[51.5%] left-[72%] w-[13%] aspect-square z-[38] drop-shadow-md', { opacity: 0, scale: 0.9, x: "-50%", y: "-50%" }, { opacity: 1, scale: 1, x: "-50%", y: "-50%" }, 'object-center', 'contain')}
            {renderGarment('shoes', t('taxonomy.categories.shoes', { defaultValue: 'Shoes' }), 'bottom-[2.5%] left-1/2 w-[60%] h-[13%] z-[10]', { opacity: 0, y: 10, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-bottom', 'contain')}

            {renderBagOverlay()}

            {showPointCloudMesh && (
              <PointCloudMeshOverlay
                garments={garments}
                liveAnatomy={liveAnatomy}
              />
            )}
          </div>
        ) : (
          <Suspense fallback={null}>
            <DynamicAvatar
              height={computedMeasurements.height}
              shoulders={computedMeasurements.shoulders}
              chest={computedMeasurements.chest}
              waist={computedMeasurements.waist}
              hip={computedMeasurements.hip || computedMeasurements.hips}
              armLength={computedMeasurements.armLength || computedMeasurements.arm_length}
              inseam={computedMeasurements.inseam}
              footLength={computedMeasurements.footLength}
              gender={computedMeasurements.gender || sex}
              skinColor={activeSkinColor}
              hair={activeHair}
              shapeParams={params}
              showGuideLines={false}
              interactive={interactive}
              className="w-full h-full"
            >
              {/* ─── Layered Clothes & Accessories (Segmented transparent PNG overlays) ─── */}
              {renderGarment('headwear', t('taxonomy.categories.headwear', { defaultValue: 'Headwear' }), 'top-[7.5%] left-1/2 w-[19%] z-[50]', { opacity: 0, y: -10, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-bottom', 'contain')}
              {renderGarment('glasses', t('taxonomy.categories.glasses', { defaultValue: 'Glasses' }), 'top-[14%] left-1/2 w-[20%] h-[5%] z-[48]', { opacity: 0, x: "-50%" }, { opacity: 1, x: "-50%" }, 'object-center', 'contain')}
              {renderGarment('earrings', t('taxonomy.sub_category.earrings', { defaultValue: 'Earrings' }), 'top-[15%] left-1/2 w-[34%] h-[7.5%] z-[46]', { opacity: 0, x: "-50%" }, { opacity: 1, x: "-50%" }, 'object-center', 'contain')}
              {renderGarment('scarf', t('taxonomy.sub_category.scarves_and_wraps', { defaultValue: 'Scarf' }), 'top-[17.0%] left-1/2 w-[32%] h-[20%] z-[36]', { opacity: 0, y: -5, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-top', 'contain')}
              {renderGarment('accessory', t('taxonomy.categories.accessory', { defaultValue: 'Accessory' }), 'top-[17.5%] left-1/2 w-[30%] aspect-square z-[35]', { opacity: 0, x: "-50%" }, { opacity: 1, x: "-50%" }, 'object-top', 'contain')}

              {renderGarment('socks', t('taxonomy.sub_category.socks', { defaultValue: 'Legwear' }), 'top-[42%] left-1/2 w-[56%] h-[54%] z-[8]', { opacity: 0, scale: 0.98, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, 'object-bottom', 'contain')}
              {renderGarment('garter', t('taxonomy.sub_category.garter_belts', { defaultValue: 'Garter' }), 'top-[40%] left-1/2 w-[58%] h-[28%] z-[12]', { opacity: 0, scale: 0.96, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, 'object-top', 'contain')}

              {garments.dress && garments.dress.url ? (
                renderGarment('dress', t('taxonomy.categories.dress', { defaultValue: 'Dress' }), dressTopo.classes, { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, dressTopo.align, 'contain')
              ) : (
                <>
                  {(!hasClosedOverTop || Boolean(tightOverLooseConflict)) && renderGarment('top', labelForRole('top', t, garments.top), topTopo.classes, { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%", scaleX: scales.chest / scales.width }, topTopo.align, 'contain')}
                  {renderGarment('bottom', t('taxonomy.categories.bottom', { defaultValue: 'Bottom' }), bottomTopo.classes, { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%", scaleX: scales.hips / scales.width }, bottomTopo.align, 'contain')}
                </>
              )}

              {renderGarment('belt', t('taxonomy.categories.belt', { defaultValue: 'Belt' }), 'top-[40.2%] left-1/2 w-[58%] h-[4.5%] z-[25]', { opacity: 0, y: 5, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-center', 'contain')}
              {renderGarment('mid_layer', labelForRole('mid_layer', t, garments.mid_layer), midLayerTopo.classes.replace('z-[30]', 'z-[25]'), { opacity: 0, scale: 0.96, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, midLayerTopo.align, 'contain')}
              {renderGarment('outerwear', labelForRole('outerwear', t, garments.outerwear), outerwearTopo.classes, { opacity: 0, scale: 0.96, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, outerwearTopo.align, 'contain')}
              {renderGarment('gloves', t('taxonomy.sub_category.gloves', { defaultValue: 'Gloves' }), 'top-[52%] left-1/2 w-[62%] h-[11%] z-[35] drop-shadow-md', { opacity: 0, scale: 0.95, x: "-50%" }, { opacity: 1, scale: 1, x: "-50%" }, 'object-center', 'contain')}
              {renderGarment('watch', t('taxonomy.sub_category.watches', { defaultValue: 'Watch' }), 'top-[51.5%] left-[72%] w-[13%] aspect-square z-[38] drop-shadow-md', { opacity: 0, scale: 0.9, x: "-50%", y: "-50%" }, { opacity: 1, scale: 1, x: "-50%", y: "-50%" }, 'object-center', 'contain')}
              {renderGarment('shoes', t('taxonomy.categories.shoes', { defaultValue: 'Shoes' }), 'bottom-[2.5%] left-1/2 w-[60%] h-[13%] z-[10]', { opacity: 0, y: 10, x: "-50%" }, { opacity: 1, y: 0, x: "-50%" }, 'object-bottom', 'contain')}

              {renderBagOverlay()}

              {showPointCloudMesh && (
                <PointCloudMeshOverlay
                  garments={garments}
                  liveAnatomy={liveAnatomy}
                />
              )}
            </DynamicAvatar>
          </Suspense>
        )}
      </div>

      {/* Aesthetic / Layering Warning Overlay — pinned at bottom above all z-[50] garment/headwear layers */}
      {showAestheticNotice && aestheticEval && ((Array.isArray(aestheticEval.issues) && aestheticEval.issues.length > 0) || aestheticEval.wardrobe_gap_note) && (
        <div
          className="absolute bottom-2.5 start-2.5 end-2.5 z-[60] max-h-[85%] overflow-y-auto pointer-events-auto"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <OutfitAestheticNotice
            evaluation={aestheticEval}
            compact={true}
            outfitItems={garmentsFor3D}
            closetItems={evalClosetItems}
            onReplaceItem={onReplaceItem}
          />
        </div>
      )}

      {/* Floating Layer Quick-Select Bar on the Mannequin (allows inspecting covered underlayers) */}
      {onItemClick && Object.keys(garments).length > 0 && (
        <div className="absolute top-2.5 end-2.5 flex flex-col gap-1 z-[55] bg-background/85 backdrop-blur-md p-1 rounded-xl border border-border shadow-md opacity-85 hover:opacity-100 transition-opacity">
          {['headwear', 'glasses', 'earrings', 'scarf', 'outerwear', 'mid_layer', 'top', 'dress', 'belt', 'garter', 'watch', 'gloves', 'bottom', 'socks', 'shoes', 'bag', 'accessory'].map((slotKey) => {
            const g = garments[slotKey];
            if (!g || !g.id) return null;
            const slotIcons = {
              headwear: '🧢',
              glasses: '🕶️',
              earrings: '💎',
              scarf: '🧣',
              outerwear: '🧥',
              mid_layer: '🧶',
              top: '👕',
              dress: '👗',
              belt: '🥋',
              garter: '🎀',
              watch: '⌚',
              gloves: '🧤',
              bottom: '👖',
              socks: '🧦',
              shoes: '👞',
              bag: '👜',
              accessory: '✨'
            };
            return (
              <button
                key={slotKey}
                type="button"
                onClick={(e) => { e.stopPropagation(); onItemClick(g.id); }}
                className="w-7 h-7 flex items-center justify-center text-xs rounded-lg hover:bg-primary-shadow hover:scale-110 active:scale-95 transition-all"
                title={labelForRole(slotKey, t, g)}
                aria-label={labelForRole(slotKey, t, g)}
              >
                {slotIcons[slotKey] || '👔'}
              </button>
            );
          })}
        </div>
      )}

      {/* 2D Bandana Wear-Style Toggle (Folded Back-Tied Band vs. Full-Crown Wrap) */}
      {interactive && hasBandana2D && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setBandanaStyleOverride(effectiveBandanaStyle === 'full' ? 'folded' : 'full');
          }}
          className={`absolute bottom-2.5 start-2.5 z-40 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold backdrop-blur-md border shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer ${
            effectiveBandanaStyle === 'full'
              ? 'bg-[#1B4D3E]/90 hover:bg-[#1B4D3E] text-white border-emerald-700/60'
              : 'bg-amber-600/90 hover:bg-amber-600 text-white border-amber-500/60'
          }`}
          title={
            effectiveBandanaStyle === 'full'
              ? t('dressing_room_3d.bandana_full_tooltip', { defaultValue: 'Full-crown bandana — tap to fold as headband' })
              : t('dressing_room_3d.bandana_folded_tooltip', { defaultValue: 'Folded headband — tap for full-crown bandana' })
          }
          aria-label={
            effectiveBandanaStyle === 'full'
              ? t('dressing_room_3d.bandana_full', { defaultValue: 'Full Bandana' })
              : t('dressing_room_3d.bandana_folded', { defaultValue: 'Folded Band' })
          }
          data-testid="toggle-bandana-style-2d-btn"
        >
          <svg
            className="w-3.5 h-3.5 shrink-0 text-white"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {effectiveBandanaStyle === 'full' ? (
              <>
                <path d="M5 14c0-4.5 3-8 7-8s7 3.5 7 8" />
                <path d="M4 14h16v2.5c0 .8-.7 1.5-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14Z" />
                <path d="M18 16.5l3 3" />
              </>
            ) : (
              <>
                <path d="M4 10.5c2-1.5 14-1.5 16 0v3.5c-2 1.2-14 1.2-16 0v-3.5Z" />
                <path d="M18.5 13l2.5 3.5" />
                <path d="M16.5 13.5l1.5 4" />
              </>
            )}
          </svg>
          <span>
            {effectiveBandanaStyle === 'full'
              ? t('dressing_room_3d.bandana_full', { defaultValue: 'Full Bandana' })
              : t('dressing_room_3d.bandana_folded', { defaultValue: 'Folded Band' })}
          </span>
        </button>
      )}

      {/* 3D Try-On Studio Trigger (visible when interactive is enabled) */}
      {interactive && enable3DTryOn && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setIsDressingRoomOpen(true);
          }}
          className="group absolute bottom-2.5 end-2.5 z-40 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-[#111315]/90 hover:bg-[var(--primary-color)] text-white backdrop-blur-md border border-white/15 hover:border-[var(--primary-color)] shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer"
          title={t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
          aria-label={t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}
          data-testid="open-dressing-room-3d-btn"
        >
          <Sparkles className="w-3.5 h-3.5 text-sky-400 group-hover:text-sky-300 animate-pulse transition-colors" />
          <span>{t('dressing_room_3d.open_button', { defaultValue: '3D Try-On' })}</span>
        </button>
      )}

      {/* Interactive 3D Try-On Dressing Room Modal */}
      {isDressingRoomOpen && (
        <Suspense fallback={null}>
          <DressingRoom3D
            open={isDressingRoomOpen}
            onOpenChange={setIsDressingRoomOpen}
            outfitItems={garmentsFor3D}
            measurements={computedMeasurements}
            sex={effectiveSex}
            skinColor={activeSkinColor}
            hair={activeHair}
            shapeParams={params}
            weather={weather}
            occasion={occasion}
            location={location}
            closetItems={closetItems}
            onReplaceItem={onReplaceItem}
            bandanaStyle={effectiveBandanaStyle}
            onBandanaStyleChange={setBandanaStyleOverride}
          />
        </Suspense>
      )}
    </div>
  );
}


