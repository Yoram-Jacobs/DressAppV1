import React, { useMemo, useState, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { buildAvatarMorphField, applyAvatarMorphsToGeometry } from '@/lib/avatarMorphField';
import {
  resolveNormalizedFootwearSpec,
  createRealisticFootwearGeometry,
  refineClosedShoeGeometry,
  createHeelGeometry,
  createFootwearHardwareGeometry,
  poseGeometry,
  buildShoeSurfaceTextures,
  buildBootSurfaceTextures,
} from '@/lib/footwearFitting';
import {
  resolveBagSpec,
  createRealisticBagGeometry,
} from '@/lib/bagBuilder3D';
import {
  resolveGloveSpec,
  createRealisticGlovesGeometry,
} from '@/lib/gloveBuilder3D';
import {
  resolveBeltSpec,
  drawBeltStrapTextureCanvas,
} from '@/lib/beltBuilder3D';
import {
  RE_SKIRT_TERMS,
  extractApparelSilhouetteProfile,
  createRealisticDressGeometry,
  createRealisticBottomGeometry,
  createRealisticTopGeometry,
  createRealisticHeadwearGeometry,
  createRealisticJumpsuitGeometry,
  createRealisticCapeGeometry,
  createRealisticSwimwearGeometry,
  createRealisticSocksGeometry,
  createRealisticGarterGeometry,
} from '@/lib/garmentBuilder3D';
import { buildUnicodeTermRegex, hasUnicodeTerm } from '@/lib/unicodeMatch';
import {
  resolveCollarLapelShaderConfig,
  attachCollarLapelShader,
  updateCollarLapelUniforms,
} from '@/lib/collarLapelShader';
import {
  isHijabGarment,
  createSynthesizedHijabTexture,
} from '@/lib/hijabTextureSynthesizer';
import {
  analyzeGarmentFit,
  classifyGroupView,
  resolveGroupViews,
} from '@/lib/garmentSilhouette';
import { buildMultiViewGarmentTextures } from '@/lib/multiViewTextureCompositor';
import {
  MALE_GLB_URL,
  FEMALE_GLB_URL,
  getTorsoSlice,
  getLegSlice,
} from '@/lib/avatarAnatomyMath';
import {
  RE_SHORTS_TERMS,
  RE_NON_TUCKABLE_TOP,
  LAYER_COLLISION_OFFSETS,
  checkTuckableTop,
  resolveBackSynthesisProfile,
  detectSleeveStyle,
  resolveEffectiveSleeveFactor,
  detectNecklineStyle,
  detectExplicitNecklineStyle,
  detectBottomRise,
  detectClosureStyle,
  detectSleeveCutStyle,
  detectGraphicPlacement,
  detectGarmentArchetypeSubtype,
  resolveGarmentSlot,
  resolveGarmentMetadataText,
  resolveMaterialPBRProps,
  resolveGarmentRenderOrder,
  isHoodedGarment,
  isOuterwearMidLayer,
} from '@/lib/garmentClassifier';
import { resolveFabricTileInfo } from '@/lib/fabricPixelSynth';
import {
  textureCache,
  remapTopTshirtSleeveUvs,
  buildBackTexture,
  buildTextureCacheKey,
  fetchAndCropTexture,
} from '@/lib/garmentTextureLoader';
import {
  createAnatomicalAccessoryGeometry,
  resolveShellFit,
} from '@/lib/anatomicalGarmentGeometry';

const JUMPSUIT_SUBTYPES = new Set(['jumpsuit', 'romper', 'overalls']);
const CAPE_SUBTYPES = new Set(['cape', 'poncho', 'shawl']);
const SWIMWEAR_SUBTYPES = new Set(['swimsuit', 'bikini', 'bodysuit']);
const SOCKS_SUBTYPES = new Set(['socks', 'tights', 'stockings', 'leg_warmers']);
const GARTER_SUBTYPES = new Set(['garter_belt']);
const JEWELRY_NECKWEAR_SUBTYPES = new Set([
  'bowtie',
  'scarf',
  'necklace',
  'choker',
  'earrings',
  'bracelet',
  'ring',
]);
const BOTTOM_RISE_OFFSETS = {
  high: 0.04,
  mid: 0,
  low: -0.045,
};
const RE_CUFFED_HEM = /(?:^|[^\p{L}\p{N}])(?:cuffed|turn[-\s]?up|rolled\s+hem|קיפול|מכפלת\s+מקופלת|مكفف|revers|umschlag|dobladillo\s+vuelto|risvolto)(?=$|[^\p{L}\p{N}])/iu;
const RE_PLEATED = /(?:^|[^\p{L}\p{N}])(?:pleated|pleats?|accordion|פליסה|קפלים|כפלים|مطوي|بليسيه|plisado|plissé|plissée|plissee|falten|pieghettato|плиссированн|плиссе|百褶|プリーツ|플리츠|प्लीटेड)(?=$|[^\p{L}\p{N}])/iu;

const DEFAULT_GARMENT_TEXTURE_STATE = {
  texture: null,
  opaqueTexture: null,
  filledTexture: null,
  wornFilledTexture: null,
  interiorOpening: null,
  dominantColor: '#CBD5E1',
  hasSleeves: true,
  aspect: 1.0,
  solidU: 0.5,
  solidV: 0.5,
  topUvLayout: null,
  headwearLayout: null,
  headwearAtlasTexture: null,
  multiViewBeltStrapTexture: null,
  backTexture: null,
  fabricTileTexture: null,
  fabricTileMeta: null,
  collarTexture: null,
  hoodTexture: null,
  backSource: null,
  sideShoeImgData: null,
  sideShoeLayout: null,
  backShoeImgData: null,
  backShoeLayout: null,
  cleanCropImgData: null,
  ready: false,
  bounds: { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true },
};

function useGarmentTexture(url, extraUrls = [], patterned = false, backSynthOptions = {}, extraViewMeta = null) {
  const synthMode = backSynthOptions?.mode || 'auto';
  const synthSlot = backSynthOptions?.rawSlot || 'top';
  const synthPreserve = Boolean(backSynthOptions?.preserveSurface);
  const synthGarmentText = backSynthOptions?.garmentText || '';
  const synthIsMale = typeof backSynthOptions?.isMale === 'boolean' ? backSynthOptions.isMale : undefined;

  const [data, setData] = useState(() => {
    if (!url) {
      return { ...DEFAULT_GARMENT_TEXTURE_STATE, ready: true };
    }
    const cacheKey = buildTextureCacheKey(url, patterned, {
      mode: synthMode,
      rawSlot: synthSlot,
      preserveSurface: synthPreserve,
      isMale: synthIsMale,
    });
    const cached = textureCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        backTexture: cached.backTexture || null,
        hoodTexture: cached.hoodTexture || null,
        headwearAtlasTexture: null,
        multiViewBeltStrapTexture: null,
        backSource: 'front-aligned',
        ready: true,
      };
    }
    return DEFAULT_GARMENT_TEXTURE_STATE;
  });
  const extraKey = (extraUrls || []).filter(Boolean).join('|');
  const extraMetaKey = extraViewMeta ? JSON.stringify(extraViewMeta) : '';

  useEffect(() => {
    const resolvedSynthOpts = {
      mode: synthMode,
      rawSlot: synthSlot,
      preserveSurface: synthPreserve,
      garmentText: synthGarmentText,
      isMale: synthIsMale,
    };
    let mounted = true;
    if (!url) {
      setData({
        texture: null,
        opaqueTexture: null,
        filledTexture: null,
        wornFilledTexture: null,
        interiorOpening: null,
        dominantColor: '#CBD5E1',
        hasSleeves: true,
        aspect: 1.0,
        solidU: 0.5,
        solidV: 0.5,
        topUvLayout: null,
        headwearLayout: null,
        headwearAtlasTexture: null,
        multiViewBeltStrapTexture: null,
        backTexture: null,
        backSource: null,
        sideShoeImgData: null,
        sideShoeLayout: null,
        backShoeImgData: null,
        backShoeLayout: null,
        cleanCropImgData: null,
        ready: true,
        bounds: { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true },
      });
      return undefined;
    }

    fetchAndCropTexture(url, patterned, resolvedSynthOpts)
      .then(async (res) => {
        if (!mounted) return;
        if (!res) throw new Error('fetchAndCropTexture returned null');
        setData((prev) => (prev.ready && prev.texture === res.texture ? prev : {
          ...res,
          headwearAtlasTexture: null,
          multiViewBeltStrapTexture: null,
          backTexture: res.backTexture || null,
          backSource: 'front-aligned',
          ready: true,
        }));

        // ── Item group: inspect all additional POV images (back, leftSide, rightSide, top) ──
        if (!res.canvas || !res.shellMask) return;
        let backCanvas = null;
        let sideShoeImgData = null;
        let sideShoeLayout = null;
        let backShoeImgData = null;
        let backShoeLayout = null;
        const candidates = extraKey ? extraKey.split('|') : [];
        const parsedMeta = extraMetaKey ? JSON.parse(extraMetaKey) : null;
        const loadedViews = [];
        for (const u of candidates) {
          if (!u || u === url) continue;
          try {
            const other = await fetchAndCropTexture(u, patterned, resolvedSynthOpts);
            if (!other?.canvas) continue;
            const hintText = [parsedMeta?.[u], u].filter(Boolean).join(' ');
            const viewRole = classifyGroupView(res.canvasStats, other.canvasStats, hintText, { inItemGroup: true });
            if (synthSlot === 'shoes') {
              const isSideHint = viewRole === 'side' || /(?:^|[\s_-])(?:side|profile|lateral)(?:$|[\s_-])/i.test(hintText);
              const singleAspSide = Number.isFinite(other.aspect)
                ? other.aspect
                : (other.cleanCropImgData ? other.cleanCropImgData.width / Math.max(1, other.cleanCropImgData.height) : 0);
              if (!sideShoeImgData && other.cleanCropImgData && (other.shoeLayout?.mode === 'side' || (isSideHint && singleAspSide >= 0.72))) {
                sideShoeImgData = other.cleanCropImgData;
                sideShoeLayout = {
                  ...(other.shoeLayout || {}),
                  mode: 'side',
                  hintedStackedSide: other.shoeLayout?.mode !== 'side',
                };
              } else if (!backShoeImgData && other.shoeLayout?.mode !== 'side' && other.cleanCropImgData) {
                const bBoxes = other.shoeLayout?.boxes;
                const isStandingBackPair = other.shoeLayout?.mode === 'pair' && Array.isArray(bBoxes) && bBoxes.length >= 2
                  && (bBoxes[1].u0 - bBoxes[0].u1 >= 0.06)
                  && bBoxes.every((bx) => {
                    const bw = bx?.pixelBox ? (bx.pixelBox.px1 - bx.pixelBox.px0 + 1) : ((bx.u1 - bx.u0) * (other.cleanCropImgData.width || 1));
                    const bh = bx?.pixelBox ? (bx.pixelBox.py1 - bx.pixelBox.py0 + 1) : ((bx.v1 - bx.v0) * (other.cleanCropImgData.height || 1));
                    const asp = bw / Math.max(1, bh);
                    return asp >= 0.38 && asp <= 0.95;
                  });
                const singleAsp = Number.isFinite(other.aspect)
                  ? other.aspect
                  : (other.cleanCropImgData.width / Math.max(1, other.cleanCropImgData.height));
                const isStandingSingleHeel = other.shoeLayout?.mode === 'top' && singleAsp >= 0.42 && singleAsp <= 0.95 && viewRole !== 'front';
                if (viewRole === 'back' || /(?:back|rear|heel)/i.test(hintText) || isStandingBackPair || isStandingSingleHeel) {
                  backShoeImgData = other.cleanCropImgData;
                  backShoeLayout = other.shoeLayout;
                }
              }
            } else {
              loadedViews.push({
                url: u,
                other,
                stats: other.canvasStats,
                shellMask: other.shellMask,
                hintText,
              });
            }
          } catch {
            // ignore unusable view
          }
        }
        if (!mounted) return;

        let resolvedViews = { back: null, leftSide: null, rightSide: null, top: null };
        if (synthSlot !== 'shoes' && loadedViews.length > 0) {
          resolvedViews = resolveGroupViews(res.canvasStats, loadedViews);
          if (resolvedViews.back?.other) {
            backCanvas = resolvedViews.back.other.fillCanvas || resolvedViews.back.other.canvas;
          }
        }

        const hasMultiNonShoeViews = Boolean(
          resolvedViews.back || resolvedViews.leftSide || resolvedViews.rightSide || resolvedViews.top
        );
        if (!hasMultiNonShoeViews && !backCanvas && !sideShoeImgData && !backShoeImgData) return;

        const multiViewTex = (synthSlot !== 'shoes' && hasMultiNonShoeViews)
          ? buildMultiViewGarmentTextures({
              slot: synthSlot,
              frontSource: res.fillCanvas || res.canvas,
              backSource: resolvedViews.back?.other?.fillCanvas || resolvedViews.back?.other?.canvas || null,
              leftSideSource: resolvedViews.leftSide?.other?.fillCanvas || resolvedViews.leftSide?.other?.canvas || null,
              rightSideSource: resolvedViews.rightSide?.other?.fillCanvas || resolvedViews.rightSide?.other?.canvas || null,
              topSource: resolvedViews.top?.other?.fillCanvas || resolvedViews.top?.other?.canvas || null,
              dominantColor: res.dominantColor,
            })
          : null;

        const nextBackTexture = multiViewTex?.backTexture
          || (backCanvas
            ? buildBackTexture({
                frontCanvas: res.canvas,
                backCanvas,
                dominantColor: res.dominantColor,
                backSynthOptions: resolvedSynthOpts,
              })
            : null);

        setData((prev) => (prev.texture === res.texture
          ? {
              ...prev,
              headwearAtlasTexture: multiViewTex?.headwearAtlasTexture || prev.headwearAtlasTexture,
              headwearLayout: multiViewTex?.headwearAtlasMeta
                ? { ...(prev.headwearLayout || {}), ...multiViewTex.headwearAtlasMeta }
                : prev.headwearLayout,
              multiViewBeltStrapTexture: multiViewTex?.beltStrapTexture || prev.multiViewBeltStrapTexture,
              fabricTileTexture: multiViewTex?.sideTileTexture || prev.fabricTileTexture,
              backTexture: nextBackTexture || prev.backTexture,
              backSource: (backCanvas || multiViewTex?.usedRealBackPhoto) ? 'photo' : prev.backSource,
              sideShoeImgData: sideShoeImgData || prev.sideShoeImgData,
              sideShoeLayout: sideShoeLayout || prev.sideShoeLayout,
              backShoeImgData: backShoeImgData || prev.backShoeImgData,
              backShoeLayout: backShoeLayout || prev.backShoeLayout,
            }
          : prev));
      })
      .catch(() => {
        // Fallback standard texture loader
        const loader = new THREE.TextureLoader();
        loader.setCrossOrigin('anonymous');
        loader.load(
          url,
          (tex) => {
            if (!mounted) return;
            tex.colorSpace = THREE.SRGBColorSpace;
            setData({
              texture: tex,
              opaqueTexture: tex,
              filledTexture: tex,
              dominantColor: '#CBD5E1',
              hasSleeves: true,
              aspect: 1.0,
              solidU: 0.5,
              solidV: 0.5,
              topUvLayout: null,
              backTexture: null,
              backSource: null,
              ready: true,
              bounds: { uMin: 0, uMax: 1, vMin: 0, vMax: 1, hasSleeves: true },
            });
          },
          undefined,
          (err) => {
            if (!mounted) return;
            console.warn('[useGarmentTexture] TextureLoader fallback failed for', url, err);
            setData((prev) => ({
              ...prev,
              ready: true,
              texture: null,
            }));
          }
        );
      });

    return () => {
      mounted = false;
    };
  }, [url, extraKey, extraMetaKey, patterned, synthMode, synthSlot, synthPreserve, synthGarmentText, synthIsMale]);

  return data;
}

export function useShoePhotoLayout(url, patterned = false) {
  const [shoeLayout, setShoeLayout] = useState(null);

  useEffect(() => {
    let mounted = true;
    if (!url) {
      setShoeLayout(null);
      return undefined;
    }
    fetchAndCropTexture(url, patterned)
      .then((res) => {
        if (mounted) setShoeLayout(res?.shoeLayout || null);
      })
      .catch(() => {
        if (mounted) setShoeLayout(null);
      });
    return () => {
      mounted = false;
    };
  }, [url, patterned]);

  return shoeLayout;
}

// ─── Sleeve Classification & Length Resolution ───

/**
 * Displaces vertices radially outward with deterministic sinusoidal bunching along
 * the torso/armpit/hem when a loose inner garment is forced under a tight outer layer.
 */
function applyLayeringBunchingDisplacement(geo, amplitude = 0.011) {
  const pos = geo?.attributes?.position;
  if (!pos) return geo;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < 0.72 || y > 1.48) continue;
    const rad = Math.hypot(x, z);
    if (rad < 0.03) continue;
    const wave = 0.55 + 0.45 * Math.sin(y * 34.0 + Math.abs(x) * 18.0);
    const bump = amplitude * wave;
    pos.setX(i, x + (x / rad) * bump);
    pos.setZ(i, z + (z / rad) * bump);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals?.();
  return geo;
}

export function GarmentMeshCore({
  garment,
  slot,
  isMale = false,
  visible = true,
  hasOuterwear = false,
  hasSleevedOuterwear = hasOuterwear,
  hasBottom = false,
  hasTop = false,
  hasDress = false,
  hasJumpsuit = false,
  hasNecktie = false,
  hasCollaredTop = false,
  collarMode = 'auto',
  shoeKind = null,
  shoeCollar = 0,
  morphInfluences = null,
  footPose = null,
  showAvatar = true,
  standaloneMode = false,
  morphField = null,
  extraLayerOffset = 0,
  renderOrderOffset = 0,
  hoodMode = 'off',
  hasHoodOn = false,
  bandanaStyle = null,
  layeringConflict = null,
  showConflictHighlight = true,
  isOverCoat = false,
  hasOverCoat = false,
  hasSleevedOverCoat = false,
  hasCoatLayer = false,
}) {
  const isStandalone = Boolean(!showAvatar || standaloneMode);
  const patternLabel = String(garment?.pattern || garment?.rawItem?.pattern || '').toLowerCase().trim();
  const metadataText = useMemo(() => resolveGarmentMetadataText(garment), [garment]);
  const rawSlot = resolveGarmentSlot(garment, slot || garment?.slot);
  const garmentText = metadataText;
  const archetypeSubtype = useMemo(
    () => detectGarmentArchetypeSubtype({ garmentText, rawSlot, garment }),
    [garmentText, rawSlot, garment]
  );
  const isJumpsuitArchetype =
    JUMPSUIT_SUBTYPES.has(archetypeSubtype) &&
    ['dress', 'outerwear', 'bottom', 'accessory'].includes(rawSlot);
  const isCapeArchetype =
    CAPE_SUBTYPES.has(archetypeSubtype) &&
    ['outerwear', 'necktie', 'accessory', 'top', 'dress'].includes(rawSlot);
  const isSwimwearArchetype =
    SWIMWEAR_SUBTYPES.has(archetypeSubtype) && rawSlot === 'dress';
  const isSocksArchetype =
    SOCKS_SUBTYPES.has(archetypeSubtype) && ['accessory', 'bottom', 'socks'].includes(rawSlot);
  const isGarterArchetype =
    GARTER_SUBTYPES.has(archetypeSubtype) && ['accessory', 'bottom', 'belt', 'garter'].includes(rawSlot);
  const isJewelryNeckwearArchetype =
    JEWELRY_NECKWEAR_SUBTYPES.has(archetypeSubtype) &&
    [
      'necktie',
      'watch',
      'accessory',
      'jewelry',
      'neckwear',
      'accessories',
      'scarf',
      'bowtie',
      'necklace',
      'choker',
      'earrings',
      'bracelet',
      'ring',
    ].includes(rawSlot);
  const backSynthProfile = useMemo(
    () => ({
      ...resolveBackSynthesisProfile({ garmentText, rawSlot, patternLabel }),
      garmentText,
      isMale: Boolean(isMale),
    }),
    [garmentText, rawSlot, patternLabel, isMale]
  );
  const isPatterned = backSynthProfile.isExplicitPattern;
  const {
    texture,
    opaqueTexture = null,
    filledTexture = null,
    wornFilledTexture = null,
    interiorOpening = null,
    dominantColor,
    hasSleeves: autoHasSleeves,
    aspect = 1.0,
    solidU = 0.5,
    solidV = 0.5,
    topUvLayout = null,
    shoeLayout = null,
    bagLayout = null,
    gloveLayout = null,
    beltLayout = null,
    headwearLayout = null,
    headwearAtlasTexture = null,
    multiViewBeltStrapTexture = null,
    canvas: cropCanvas = null,
    cleanCropImgData = null,
    sideShoeImgData = null,
    sideShoeLayout = null,
    backShoeImgData = null,
    backShoeLayout = null,
    shellMask = null,
    backTexture = null,
    fabricTileTexture = null,
    fabricTileMeta = null,
    collarTexture = null,
    hoodTexture = null,
    backSource = null,
    ready: textureReady = false,
  } = useGarmentTexture(garment?.url, garment?.extraViews, isPatterned, backSynthProfile, garment?.extraViewMeta);

  const pbrProps = useMemo(() => resolveMaterialPBRProps(garmentText, rawSlot), [garmentText, rawSlot]);
  const footwearSpec = useMemo(
    () =>
      rawSlot === 'shoes'
        ? resolveNormalizedFootwearSpec(garment, { garmentText, photoLayout: shoeLayout })
        : null,
    [rawSlot, garment, garmentText, shoeLayout]
  );
  const bagSpec = useMemo(
    () => (rawSlot === 'bag' ? resolveBagSpec(garment, aspect) : null),
    [rawSlot, garment, aspect]
  );
  const gloveSpec = useMemo(
    () => (rawSlot === 'gloves' ? resolveGloveSpec({ ...(garment || {}), title: garmentText }) : null),
    [rawSlot, garment, garmentText]
  );
  const beltSpec = useMemo(
    () => (rawSlot === 'belt' ? resolveBeltSpec(garment, garmentText) : null),
    [rawSlot, garment, garmentText]
  );
  const beltStrapTexture = useMemo(() => {
    if (rawSlot !== 'belt' || typeof document === 'undefined') return null;
    try {
      const canvas = document.createElement('canvas');
      drawBeltStrapTextureCanvas(canvas, beltLayout, beltSpec);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      return tex;
    } catch {
      return null;
    }
  }, [rawSlot, beltLayout, beltSpec]);

  useEffect(() => {
    return () => {
      beltStrapTexture?.dispose?.();
    };
  }, [beltStrapTexture]);

  const shoeTextures = useMemo(() => {
    if (rawSlot !== 'shoes' || !shoeLayout || shoeLayout.mode === 'side') return null;
    const kind = footwearSpec?.kind || 'sneaker';
    if (!cleanCropImgData && !cropCanvas) return null;
    if (kind === 'boot' || kind === 'ankle_boot' || kind === 'flat' || kind === 'heel') {
      try {
        return buildBootSurfaceTextures({
          imgData: cleanCropImgData,
          canvas: cropCanvas,
          shoeLayout,
          dominantColor,
          sideViewImgData: sideShoeImgData,
          sideViewLayout: sideShoeLayout,
          backViewImgData: backShoeImgData,
          backViewLayout: backShoeLayout,
        });
      } catch {
        return null;
      }
    }
    if (kind !== 'sneaker' && kind !== 'loafer') return null;
    try {
      return buildShoeSurfaceTextures({
        imgData: cleanCropImgData,
        canvas: cropCanvas,
        shoeLayout,
        dominantColor,
        sideViewImgData: sideShoeImgData,
        sideViewLayout: sideShoeLayout,
        backViewImgData: backShoeImgData,
        backViewLayout: backShoeLayout,
      });
    } catch {
      return null;
    }
  }, [rawSlot, footwearSpec?.kind, shoeLayout, cleanCropImgData, cropCanvas, dominantColor, sideShoeImgData, sideShoeLayout, backShoeImgData, backShoeLayout]);

  useEffect(() => {
    return () => {
      shoeTextures?.upperTexture?.dispose?.();
      shoeTextures?.tongueTexture?.dispose?.();
    };
  }, [shoeTextures]);

  const effectiveShoeLayout = useMemo(() => {
    if (!shoeLayout) return null;
    if (!shoeTextures) return shoeLayout;
    return {
      ...shoeLayout,
      hasUnwrappedUpperAtlas: Boolean(shoeTextures.hasUnwrappedUpperAtlas),
      hasDedicatedTongueTexture: Boolean(shoeTextures.hasDedicatedTongueTexture),
      hasBootAtlas: Boolean(shoeTextures.hasBootAtlas),
    };
  }, [shoeLayout, shoeTextures]);

  // ── Silhouette shell fit: resolve early so base geometry and templates can safely use shellFit parameters ──
  const shellFit = useMemo(
    () => resolveShellFit({ rawSlot, garmentText, isMale, hasOuterwear, hasBottom, garment, aspect, shellMask, isOverCoat, hasOverCoat }),
    [rawSlot, garmentText, isMale, hasOuterwear, hasBottom, garment, aspect, shellMask, isOverCoat, hasOverCoat]
  );
  const fitProfile = useMemo(
    () => analyzeGarmentFit({
      garment,
      rawSlot,
      garmentText,
      shellMask,
      isSkirt: Boolean(shellFit?.isSkirt),
    }),
    [garment, rawSlot, garmentText, shellMask, shellFit]
  );
  const itemIsHooded = useMemo(
    () => isHoodedGarment({
      rawSlot,
      garmentText,
      slot: slot || garment?.slot,
      category: garment?.category || garment?.rawItem?.category,
    }),
    [rawSlot, garmentText, slot, garment]
  );

  const apparelSilhouette = useMemo(
    () =>
      (['dress', 'bottom', 'top', 'outerwear'].includes(rawSlot)) && shellMask
        ? extractApparelSilhouetteProfile({
            shellMask,
            aspect,
            rawSlot,
            isSkirt: Boolean(shellFit?.isSkirt),
            garment,
            garmentText,
          })
        : null,
    [rawSlot, shellMask, aspect, shellFit?.isSkirt, garment, garmentText]
  );

  const fabricTileInfo = useMemo(() => {
    if (!fabricTileMeta || !fabricTileTexture) return null;
    return resolveFabricTileInfo({ fabricTileMeta, topUvLayout, shellFit, isMale, rawSlot });
  }, [fabricTileMeta, fabricTileTexture, topUvLayout, shellFit, isMale, rawSlot]);

  // Only strip/hide garment interiors when the avatar is visible (Standalone "Garment Only"
  // mode preserves the original interior photo texture and UV range).
  const activeTopUvLayout = useMemo(() => {
    if (!topUvLayout) return null;
    if (!isStandalone) return topUvLayout;
    if (!topUvLayout.interiorOpening) return topUvLayout;
    const { interiorOpening: _omit, ...rest } = topUvLayout;
    return rest;
  }, [topUvLayout, isStandalone]);

  // Build the appropriate 3D geometry matching this slot and garment type
  // (authored in the avatar's base, un-morphed coordinate space)
  const baseGeometry = useMemo(() => {
    if (!visible) return null;

    // Morph-driven reshaping is applied afterwards via the avatar morph field
    const yShift = 0;
    const rxShift = Number.isFinite(extraLayerOffset) ? extraLayerOffset : 0;
    const anatomy = garment?.garment_anatomy || garment?.rawItem?.garment_anatomy || null;
    const silhouetteShape = anatomy?.silhouette_shape || null;
    const sideSlits = anatomy?.side_slits || null;
    const closureStyle = detectClosureStyle({ garmentText, garment });
    const hasFrontOpening =
      typeof anatomy?.has_front_opening === 'boolean'
        ? anatomy.has_front_opening
        : (['button_up', 'zip_up', 'open_front', 'wrap'].includes(closureStyle) ? true : null);
    const sleeveCutStyle = detectSleeveCutStyle({ garmentText, garment });
    const graphicPlacement = detectGraphicPlacement({ garmentText, garment });
    const bottomRise = detectBottomRise({ garmentText, garment });
    const riseOffset = BOTTOM_RISE_OFFSETS[bottomRise] ?? 0;
    const cuffedHem = Boolean(anatomy?.cuffed_hem || anatomy?.cuffedHem || RE_CUFFED_HEM.test(garmentText));
    const pleated = Boolean(anatomy?.pleated || anatomy?.pleat_style || RE_PLEATED.test(garmentText));

    // 0a. SOCKS, STOCKINGS, TIGHTS & LEG WARMERS
    if (isSocksArchetype) {
      return createRealisticSocksGeometry({
        isMale,
        subtype: archetypeSubtype,
        layerOffset: (archetypeSubtype === 'tights' ? LAYER_COLLISION_OFFSETS.base_top : 0.0025) + rxShift,
        garmentText,
        garment,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 0a2. GARTER BELTS & THIGH GARTERS
    if (isGarterArchetype) {
      return createRealisticGarterGeometry({
        isMale,
        layerOffset: LAYER_COLLISION_OFFSETS.base_top + 0.002 + rxShift,
        garmentText,
        garment,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 0b. CAPE, PONCHO & SHAWL
    if (isCapeArchetype) {
      const coatDelta = LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear;
      const baseCapeOff = isOverCoat
        ? LAYER_COLLISION_OFFSETS.outer_coat
        : (hasOverCoat ? LAYER_COLLISION_OFFSETS.mid_layer + 0.003 : LAYER_COLLISION_OFFSETS.outerwear);
      const extraCapeShift = isOverCoat ? Math.max(0, rxShift - coatDelta) : rxShift;
      return createRealisticCapeGeometry({
        isMale,
        subtype: archetypeSubtype,
        yTop: shellFit?.yTop,
        yBottom: shellFit?.yBottom,
        layerOffset: baseCapeOff + extraCapeShift,
        silhouetteShape,
        sideSlits,
        closureStyle,
        hasFrontOpening,
        isHooded: itemIsHooded,
        garmentText,
        garment,
        shellMask,
        aspect,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 0c. JUMPSUIT, ROMPER & OVERALLS
    if (isJumpsuitArchetype) {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'dress', aspect, garment });
      const necklineStyle = detectExplicitNecklineStyle({ garmentText, garment });
      const isExplicitSleeveless =
        sleeveStyle.type === 'sleeveless' &&
        (sleeveStyle.source === 'anatomy' || sleeveStyle.source === 'explicit');
      const hasJumpSleeves =
        !isExplicitSleeveless &&
        archetypeSubtype !== 'overalls' &&
        (autoHasSleeves || sleeveStyle.factor >= 0.45 || Boolean(apparelSilhouette?.sleeveFromMask));
      const isConflictingJump = Boolean(layeringConflict && layeringConflict.inner_role === 'dress');
      const jumpGeo = createRealisticJumpsuitGeometry({
        isMale,
        subtype: archetypeSubtype,
        hasSleeves: hasJumpSleeves && (!hasSleevedOuterwear || isConflictingJump),
        sleeveFactor: resolveEffectiveSleeveFactor({
          sleeveStyle,
          sleeveFromMask: apparelSilhouette?.sleeveFromMask,
          suppress: (hasSleevedOuterwear && !isConflictingJump) || isExplicitSleeveless,
        }),
        sleeveCutStyle,
        necklineStyle,
        layerOffset: (isConflictingJump ? Math.max(LAYER_COLLISION_OFFSETS.mid_layer, 0.017) : LAYER_COLLISION_OFFSETS.mid_layer) + rxShift,
        riseOffset,
        cuffedHem,
        pleated,
        closureStyle,
        hasFrontOpening,
        silhouetteShape,
        sideSlits,
        graphicPlacement,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        topUvLayout,
        fabricTileInfo,
        getTorsoSlice,
        getLegSlice,
      });
      if (isConflictingJump && jumpGeo) {
        applyLayeringBunchingDisplacement(jumpGeo, 0.011);
      }
      return jumpGeo;
    }

    // 0d. SWIMWEAR, BIKINI & BODYSUIT
    if (isSwimwearArchetype) {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'dress', aspect, garment });
      const necklineStyle = detectExplicitNecklineStyle({ garmentText, garment });
      const isExplicitSleeveless =
        sleeveStyle.type === 'sleeveless' &&
        (sleeveStyle.source === 'anatomy' || sleeveStyle.source === 'explicit');
      const hasSwimSleeves =
        !isExplicitSleeveless &&
        archetypeSubtype !== 'bikini' &&
        (sleeveStyle.factor >= 0.45 || Boolean(apparelSilhouette?.sleeveFromMask));
      return createRealisticSwimwearGeometry({
        isMale,
        subtype: archetypeSubtype,
        necklineStyle,
        hasSleeves: hasSwimSleeves,
        sleeveFactor: resolveEffectiveSleeveFactor({
          sleeveStyle,
          sleeveFromMask: apparelSilhouette?.sleeveFromMask,
          suppress: isExplicitSleeveless,
        }),
        sleeveCutStyle,
        layerOffset: LAYER_COLLISION_OFFSETS.base_top + rxShift,
        riseOffset,
        silhouetteShape,
        closureStyle,
        garmentText,
        garment,
        shellMask,
        aspect,
        topUvLayout,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 1. TOP (Parametric Photo-Silhouette Tops, Corsets, Bustiers, Strapless & Hoodies)
    if (rawSlot === 'top') {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'top', aspect, garment });
      const explicitNecklineStyle = detectExplicitNecklineStyle({ garmentText, garment });
      const necklineStyle = explicitNecklineStyle || 'crew_neck';
      const isStraplessTop = shellFit?.isStrapless || necklineStyle === 'strapless';
      const isExplicitOuterwear = hasUnicodeTerm(garmentText, RE_NON_TUCKABLE_TOP);
      const isTuckable = !isExplicitOuterwear;
      const isConflictingInner = Boolean(
        layeringConflict && (layeringConflict.inner_role || 'top') === 'top'
      );
      const isTucked = hasBottom && isTuckable && !isConflictingInner;
      const baseTopOff = Math.min(LAYER_COLLISION_OFFSETS.mid_layer, 0.0055);
      // When covered by outerwear, always keep the inner top/hoodie strictly inside the
      // outer shell (even when a layeringConflict advisory badge is active) so the inner
      // garment never pokes through the jacket/coat torso, shoulders, or sleeves.
      const innerTopShift = hasOuterwear ? Math.min(rxShift, 0.004) : rxShift;
      const layerOffset = (
        hasOuterwear
          ? LAYER_COLLISION_OFFSETS.base_top
          : isConflictingInner
            ? Math.max(LAYER_COLLISION_OFFSETS.mid_layer, 0.017)
            : isTucked
              ? LAYER_COLLISION_OFFSETS.base_top
              : (hasBottom ? Math.min(LAYER_COLLISION_OFFSETS.mid_layer, 0.0065) : baseTopOff)
      ) + innerTopShift;

      const isExplicitSleeveless =
        sleeveStyle.type === 'sleeveless' &&
        (sleeveStyle.source === 'anatomy' || sleeveStyle.source === 'explicit');
      const pullHoodOverOuterwear = Boolean(itemIsHooded && hasOuterwear);
      const outerLayerClearance = hasCoatLayer ? 0.036 : 0.026;
      const topShoulderOffset = (hasOuterwear ? 0.0025 : (isTucked || !hasBottom ? LAYER_COLLISION_OFFSETS.base_top : 0.0032)) + Math.max(0, renderOrderOffset) * 0.0035;
      const topGeo = createRealisticTopGeometry({
        isMale,
        isOuterwear: false,
        hasSleeves: !hasSleevedOuterwear && !isStraplessTop && !isExplicitSleeveless,
        sleeveFactor: resolveEffectiveSleeveFactor({
          sleeveStyle,
          sleeveFromMask: apparelSilhouette?.sleeveFromMask,
          suppress: hasSleevedOuterwear || isStraplessTop || isExplicitSleeveless,
        }),
        hasBottom,
        hasOuterwear,
        hasSleevedOuterwear,
        isTucked,
        isHooded: itemIsHooded,
        hoodMode,
        pullHoodOverOuterwear,
        outerLayerClearance,
        hasNecktie,
        collarMode,
        yTop: undefined,
        yBottom: shellFit?.yBottom,
        layerOffset,
        shoulderOffset: topShoulderOffset,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        necklineStyle: explicitNecklineStyle,
        sleeveCutStyle,
        silhouetteShape,
        sideSlits,
        closureStyle,
        hasFrontOpening,
        graphicPlacement,
        topUvLayout: activeTopUvLayout,
        fabricTileInfo,
        getTorsoSlice,
        getLegSlice,
      });
      if (isConflictingInner && !hasOuterwear && topGeo) {
        applyLayeringBunchingDisplacement(topGeo, 0.011);
      }
      if (
        topGeo &&
        topUvLayout &&
        (topUvLayout.left?.hasBand || topUvLayout.right?.hasBand) &&
        sleeveStyle.factor <= 0.62 &&
        !topGeo.userData?.hasMappedSleeveUvs &&
        topGeo.attributes?.uv &&
        !fabricTileInfo?.applyToSleeves
      ) {
        remapTopTshirtSleeveUvs(topGeo.attributes.position, topGeo.attributes.uv, topUvLayout, topGeo);
      }
      return topGeo;
    }

    // 2. OUTERWEAR (Parametric Photo-Silhouette Blazers, Coats, Trenches, Cardigans & Hooded Outerwear)
    if (rawSlot === 'outerwear') {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'outerwear', aspect, garment });
      const explicitNecklineStyle = detectExplicitNecklineStyle({ garmentText, garment });
      const coatDelta = LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear;
      const baseOwOff = isOverCoat
        ? LAYER_COLLISION_OFFSETS.outer_coat
        : (hasOverCoat ? LAYER_COLLISION_OFFSETS.mid_layer + 0.003 : LAYER_COLLISION_OFFSETS.outerwear);
      const extraCoatShift = isOverCoat ? Math.max(0, rxShift - coatDelta) : rxShift;
      const layerOffset = baseOwOff + extraCoatShift;
      const suppressInnerSleeves = Boolean(hasSleevedOverCoat);
      const pullHoodOverOuterwear = Boolean(itemIsHooded && hasOverCoat);
      const outerLayerClearance = 0.040;

      const isExplicitSleevelessOw =
        sleeveStyle.type === 'sleeveless' &&
        (sleeveStyle.source === 'anatomy' || sleeveStyle.source === 'explicit');
      const hasInnerUpper = Boolean(hasTop || hasDress || hasJumpsuit);
      const owShoulderLayersUnder = (hasInnerUpper ? 1 : 0) + (isOverCoat ? Math.max(1, renderOrderOffset) : Math.max(0, renderOrderOffset));
      const owShoulderOffset = owShoulderLayersUnder === 0
        ? (isOuterwearMidLayer(garmentText) ? 0.0040 : 0.0045)
        : (0.0060 + owShoulderLayersUnder * 0.0050);
      return createRealisticTopGeometry({
        isMale,
        isOuterwear: true,
        isOverCoat: Boolean(isOverCoat),
        hasSleeves: !suppressInnerSleeves && !isExplicitSleevelessOw,
        sleeveFactor: resolveEffectiveSleeveFactor({
          sleeveStyle,
          sleeveFromMask: apparelSilhouette?.sleeveFromMask,
          suppress: suppressInnerSleeves || isExplicitSleevelessOw,
        }),
        hasBottom,
        hasOuterwear: Boolean(hasOverCoat),
        hasSleevedOuterwear: suppressInnerSleeves,
        isTucked: false,
        isHooded: itemIsHooded,
        hoodMode,
        pullHoodOverOuterwear,
        outerLayerClearance,
        hasNecktie,
        collarMode,
        yTop: undefined,
        yBottom: shellFit?.yBottom,
        layerOffset,
        shoulderOffset: owShoulderOffset,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        necklineStyle: explicitNecklineStyle,
        sleeveCutStyle,
        silhouetteShape,
        sideSlits,
        closureStyle,
        hasFrontOpening,
        graphicPlacement,
        topUvLayout: activeTopUvLayout,
        fabricTileInfo,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 3. DRESS (Parametric Photo-Silhouette Contoured Dress)
    if (rawSlot === 'dress') {
      const sleeveStyle = detectSleeveStyle({ garmentText, rawSlot: 'dress', aspect, garment });
      const explicitNecklineStyle = detectExplicitNecklineStyle({ garmentText, garment });
      const necklineStyle = explicitNecklineStyle || 'crew_neck';
      const hasExplicitDressSleeves =
        hasUnicodeTerm(garmentText, buildUnicodeTermRegex(['sleeve', 'sleeves', 'שרוול', 'שרוולים', 'manche', 'manga', 'ärmel'])) ||
        Boolean(garment?.garment_anatomy?.sleeve_length && garment.garment_anatomy.sleeve_length !== 'sleeveless');
      const isOffShoulderOrSweetheartDress =
        necklineStyle === 'off_shoulder' ||
        necklineStyle === 'sweetheart' ||
        garment?.garment_anatomy?.neckline === 'off_shoulder' ||
        garment?.garment_anatomy?.neckline === 'sweetheart';
      const isExplicitSleevelessDress =
        sleeveStyle.type === 'sleeveless' &&
        (sleeveStyle.source === 'anatomy' || sleeveStyle.source === 'explicit') &&
        !isOffShoulderOrSweetheartDress;
      const hasDressSleeves =
        !isExplicitSleevelessDress &&
        ((sleeveStyle.type !== 'sleeveless' && (autoHasSleeves || hasExplicitDressSleeves || sleeveStyle.factor >= 0.16)) ||
          Boolean(apparelSilhouette?.sleeveFromMask) ||
          isOffShoulderOrSweetheartDress);

      const isConflictingDress = Boolean(layeringConflict && layeringConflict.inner_role === 'dress');
      const dressGeo = createRealisticDressGeometry({
        isMale,
        hasSleeves: hasDressSleeves,
        sleeveFactor: resolveEffectiveSleeveFactor({
          sleeveStyle,
          sleeveFromMask: apparelSilhouette?.sleeveFromMask,
          suppress: isExplicitSleevelessDress,
        }),
        yTop: undefined,
        yBottom: shellFit?.yBottom,
        layerOffset: (isConflictingDress ? Math.max(LAYER_COLLISION_OFFSETS.mid_layer, 0.017) : LAYER_COLLISION_OFFSETS.mid_layer) + rxShift,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        necklineStyle: explicitNecklineStyle,
        sleeveCutStyle,
        silhouetteShape,
        sideSlits,
        closureStyle,
        hasFrontOpening,
        pleated,
        graphicPlacement,
        topUvLayout: activeTopUvLayout,
        fabricTileInfo,
        getTorsoSlice,
        getLegSlice,
      });
      if (isConflictingDress && dressGeo) {
        applyLayeringBunchingDisplacement(dressGeo, 0.011);
      }
      return dressGeo;
    }

    // 4. BOTTOM (Parametric Photo-Silhouette Skirts, Trousers & Shorts)
    if (rawSlot === 'bottom') {
      const isSkirt = Boolean(shellFit?.isSkirt) || hasUnicodeTerm(garmentText, RE_SKIRT_TERMS);
      const isShorts = !isSkirt && (
        hasUnicodeTerm(garmentText, RE_SHORTS_TERMS) ||
        shellFit?.lengthType === 'shorts' ||
        shellFit?.lengthType === 'mini_shorts' ||
        shellFit?.lengthType === 'bermuda'
      );

      const hasBootShoe = shoeKind === 'boot' || shoeKind === 'ankle_boot';
      return createRealisticBottomGeometry({
        isMale,
        isSkirt,
        isShorts,
        yTop: (isMale ? 1.08 : 1.05) + yShift,
        yHem: shellFit?.yBottom,
        layerOffset: LAYER_COLLISION_OFFSETS.bottom + rxShift,
        garmentText,
        garment,
        shellMask,
        aspect,
        fitProfile,
        silhouetteProfile: apparelSilhouette,
        riseOffset,
        cuffedHem,
        pleated,
        silhouetteShape,
        sideSlits,
        closureStyle,
        hasFrontOpening,
        hasBootShoe,
        bootCollarY: hasBootShoe ? (Number(shoeCollar) || (shoeKind === 'boot' ? 0.40 : 0.15)) : 0,
        interiorOpening: isStandalone ? null : interiorOpening,
        getTorsoSlice,
        getLegSlice,
      });
    }

    // 5. SHOES
    if (rawSlot === 'shoes') {
      const rawShoeGeo = createRealisticFootwearGeometry({
        isMale,
        spec: footwearSpec,
        layout: effectiveShoeLayout,
        standalone: isStandalone,
      });
      return refineClosedShoeGeometry(rawShoeGeo, {
        isMale,
        spec: footwearSpec,
        standalone: isStandalone,
      });
    }

    // 6. BAGS (backpack, belt_bag, crossbody, shoulder, tote, handbag, clutch)
    if (rawSlot === 'bag') {
      const coatBoost = hasCoatLayer && hasOuterwear ? (LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear) : 0;
      const bagLayerOffset =
        (hasOuterwear ? LAYER_COLLISION_OFFSETS.outer_accessory : LAYER_COLLISION_OFFSETS.mid_layer + 0.004) + coatBoost + rxShift;
      return createRealisticBagGeometry({
        isMale,
        spec: bagSpec,
        layerOffset: bagLayerOffset,
        standalone: isStandalone,
        shellMask,
      });
    }

    // 7. HEADWEAR (Baseball Caps, Fedoras, Beanies, Berets, Cowboy Hats, Headscarves)
    if (rawSlot === 'headwear') {
      const hatOffset = LAYER_COLLISION_OFFSETS.outer_accessory + rxShift;
      return createRealisticHeadwearGeometry({
        isMale,
        layerOffset: hatOffset,
        garmentText,
        garment,
        shellMask,
        aspect,
        headwearLayout,
        bandanaStyle,
        hasHoodOn: Boolean(hasHoodOn),
      });
    }

    // 7b. GLOVES & MITTENS (Full 5-finger, fingerless, mittens, opera/elbow gloves)
    if (rawSlot === 'gloves') {
      const gloveOffset = Math.max(0.0024, (extraLayerOffset || 0) + 0.0028);
      return createRealisticGlovesGeometry({
        isMale,
        spec: gloveSpec,
        layout: gloveLayout,
        layerOffset: gloveOffset,
        standalone: isStandalone,
        garment,
      });
    }

    // 8. ACCESSORIES (watch, necktie/scarf/bowtie/jewelry, belt, glasses)
    const coatBoost = hasCoatLayer && rawSlot !== 'belt' ? (LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear) : 0;
    const accessoryLayerOffset =
      (rawSlot === 'necktie'
        ? LAYER_COLLISION_OFFSETS.outer_accessory
        : rawSlot === 'belt'
          ? LAYER_COLLISION_OFFSETS.belt
          : LAYER_COLLISION_OFFSETS.outer_accessory) + coatBoost;
    const accessorySlot = isJewelryNeckwearArchetype ? archetypeSubtype : rawSlot;
    return createAnatomicalAccessoryGeometry(accessorySlot, {
      isMale,
      layerOffset: accessoryLayerOffset + rxShift,
      hasBottom,
      hasOuterwear,
      hasTop,
      hasCollaredTop,
      collarOpen: collarMode === 'open',
      garmentText,
      aspect,
      beltSpec,
      beltLayout,
      subtype: isJewelryNeckwearArchetype ? archetypeSubtype : undefined,
    });
  }, [visible, rawSlot, garmentText, isMale, hasOuterwear, hasSleevedOuterwear, hasBottom, hasTop, hasDress, hasJumpsuit, hasNecktie, hasCollaredTop, collarMode, shoeKind, shoeCollar, autoHasSleeves, aspect, topUvLayout, activeTopUvLayout, interiorOpening, fabricTileInfo, footwearSpec, effectiveShoeLayout, bagSpec, gloveSpec, gloveLayout, beltSpec, beltLayout, headwearLayout, bandanaStyle, hasHoodOn, isStandalone, shellMask, shellFit, fitProfile, apparelSilhouette, garment, extraLayerOffset, renderOrderOffset, itemIsHooded, hoodMode, layeringConflict, isOverCoat, hasOverCoat, hasSleevedOverCoat, hasCoatLayer, archetypeSubtype, isSocksArchetype, isGarterArchetype, isCapeArchetype, isJumpsuitArchetype, isSwimwearArchetype, isJewelryNeckwearArchetype]);

  const geometry = useMemo(() => {
    const isRigidAccessory =
      rawSlot === 'headwear' ||
      rawSlot === 'glasses' ||
      archetypeSubtype === 'earrings' ||
      Boolean(baseGeometry?.userData?.isRigidAnchor);
    const upperHasArmSleeves =
      (['top', 'outerwear', 'dress'].includes(rawSlot) || isJumpsuitArchetype || isSwimwearArchetype) &&
      (baseGeometry?.userData?.hasSleeves === true ||
        (baseGeometry?.userData?.hasSleeves === undefined &&
          Boolean(baseGeometry?.userData?.yTop) &&
          !baseGeometry?.userData?.isStrapless &&
          (Boolean(apparelSilhouette?.sleeveFromMask) || detectSleeveStyle({ garmentText, rawSlot, aspect, garment }).factor > 0.05)));
    const hasInnerUpper = Boolean(hasTop || hasDress || hasJumpsuit);
    const owLayersUnder = (hasInnerUpper ? 1 : 0) + (isOverCoat ? Math.max(1, renderOrderOffset) : Math.max(0, renderOrderOffset));
    const shoulderClearance =
      rawSlot === 'outerwear'
        ? (owLayersUnder === 0 ? 0.0035 : (0.0055 + owLayersUnder * 0.0045))
        : (rawSlot === 'top' || rawSlot === 'dress' || isJumpsuitArchetype || isSwimwearArchetype)
          ? ((rawSlot === 'top' && hasOuterwear ? 0.0020 : 0.0025) + Math.max(0, renderOrderOffset) * 0.0035)
          : undefined;
    const morphed = isStandalone
      ? baseGeometry
      : applyAvatarMorphsToGeometry(baseGeometry, morphField, morphInfluences, {
          includeArms:
            rawSlot === 'watch' ||
            rawSlot === 'gloves' ||
            archetypeSubtype === 'bracelet' ||
            archetypeSubtype === 'ring' ||
            upperHasArmSleeves ||
            (rawSlot === 'bag' &&
              bagSpec &&
              !bagSpec.hasLongShoulderStrap &&
              bagSpec.kind !== 'backpack' &&
              bagSpec.kind !== 'belt_bag'),
          rigidAnchor: isRigidAccessory,
          exactLowerBody:
            rawSlot === 'shoes' ||
            isSocksArchetype ||
            isGarterArchetype ||
            isJumpsuitArchetype ||
            (rawSlot === 'bottom' && !shellFit?.isSkirt),
          minClearance: rawSlot === 'outerwear' ? (isOverCoat ? 0.030 : (hasOverCoat ? 0.011 : (isOuterwearMidLayer(garmentText) ? 0.014 : 0.022))) : undefined,
          minShoulderClearance: shoulderClearance,
        });
    // Footwear follows the heeled foot pose applied to the avatar
    return rawSlot === 'shoes' ? poseGeometry(morphed, footPose) : morphed;
  }, [baseGeometry, morphField, morphInfluences, rawSlot, bagSpec, footPose, isStandalone, shellFit?.isSkirt, apparelSilhouette, garmentText, aspect, garment, isOverCoat, hasOverCoat, hasOuterwear, hasTop, hasDress, hasJumpsuit, renderOrderOffset, archetypeSubtype, isSocksArchetype, isGarterArchetype, isJumpsuitArchetype, isSwimwearArchetype]);

  const heelGeometry = useMemo(
    () => (rawSlot === 'shoes' && visible && footwearSpec && footwearSpec.heelHeight >= 0.02
      ? createHeelGeometry({ isMale, spec: footwearSpec, pose: footPose })
      : null),
    [rawSlot, visible, isMale, footwearSpec, footPose]
  );

  const hardwareGeometry = useMemo(() => {
    if (rawSlot !== 'shoes' || !visible || !footwearSpec) return null;
    const baseHw = createFootwearHardwareGeometry({ isMale, spec: footwearSpec, layout: shoeLayout, pose: null });
    if (!baseHw) return null;
    const morphedHw = isStandalone
      ? baseHw
      : applyAvatarMorphsToGeometry(baseHw, morphField, morphInfluences, {
          exactLowerBody: true,
        });
    const posedHw = poseGeometry(morphedHw, footPose);
    if (morphedHw !== baseHw) baseHw.dispose?.();
    if (posedHw !== morphedHw) morphedHw.dispose?.();
    return posedHw;
  }, [rawSlot, visible, isMale, footwearSpec, shoeLayout, footPose, isStandalone, morphField, morphInfluences]);

  // VRAM cleanup: dispose transient morphed and generated geometries on unmount / recompute
  useEffect(() => {
    return () => {
      if (baseGeometry) baseGeometry.dispose?.();
      if (geometry && geometry !== baseGeometry) geometry.dispose?.();
      if (heelGeometry) heelGeometry.dispose?.();
      if (hardwareGeometry) hardwareGeometry.dispose?.();
    };
  }, [baseGeometry, geometry, heelGeometry, hardwareGeometry]);

  const isHijab = useMemo(() => {
    if (rawSlot !== 'headwear') return false;
    const hatKind = baseGeometry?.userData?.hatKind;
    if (hatKind === 'hijab') return true;
    if (
      hatKind &&
      ['baseball_cap', 'beanie', 'fedora', 'cowboy', 'beret', 'flat_cap', 'legionnaire', 'trapper', 'newsboy', 'bandana', 'headband'].includes(hatKind)
    ) {
      return false;
    }
    return isHijabGarment(garmentText, garment);
  }, [rawSlot, baseGeometry, garmentText, garment]);

  const hijabTexture = useMemo(() => {
    if (!visible || !isHijab || typeof document === 'undefined') return null;
    if (!cleanCropImgData && !cropCanvas) return null;
    try {
      return createSynthesizedHijabTexture({
        imgData: cleanCropImgData,
        canvas: cropCanvas,
        dominantColor,
      });
    } catch {
      return null;
    }
  }, [visible, isHijab, cleanCropImgData, cropCanvas, dominantColor]);

  useEffect(() => {
    return () => {
      hijabTexture?.dispose?.();
    };
  }, [hijabTexture]);

  const isTuckableTop = checkTuckableTop(rawSlot, garmentText);
  const shouldTuck = isTuckableTop && hasBottom;
  const isOpaqueSlot =
    isSocksArchetype ||
    isCapeArchetype ||
    isJumpsuitArchetype ||
    isSwimwearArchetype ||
    isJewelryNeckwearArchetype ||
    [
      'top',
      'outerwear',
      'dress',
      'bottom',
      'shoes',
      'bag',
      'belt',
      'necktie',
      'watch',
      'headwear',
      'gloves',
      'accessory',
      'jewelry',
      'neckwear',
      'accessories',
      'bowtie',
      'scarf',
      'necklace',
      'choker',
      'earrings',
      'bracelet',
      'ring',
    ].includes(rawSlot);

  const hasLapelProfileAttr = Boolean(baseGeometry?.attributes?.aLapelProfile);
  const collarLapelConfig = useMemo(() => {
    if (!hasLapelProfileAttr || !['top', 'outerwear', 'dress'].includes(rawSlot)) {
      return resolveCollarLapelShaderConfig({ rawSlot: 'none' });
    }
    const geoUD = baseGeometry?.userData;
    return resolveCollarLapelShaderConfig({
      rawSlot,
      garmentText,
      isTailoredBlazer: typeof geoUD?.isTailoredBlazer === 'boolean' ? geoUD.isTailoredBlazer : undefined,
      isBlazerOrJacket: typeof geoUD?.hasLapelOuterwear === 'boolean' ? geoUD.hasLapelOuterwear : undefined,
      isHooded: itemIsHooded,
      hoodMode,
      isCollaredShirt: typeof geoUD?.hasStandingCollar === 'boolean' ? geoUD.hasStandingCollar : hasCollaredTop,
      collarOpen: typeof geoUD?.collarOpen === 'boolean' ? geoUD.collarOpen : (collarMode === 'open' ? true : collarMode === 'buttoned' ? false : !hasNecktie),
      collarPreset: geoUD?.collarPreset || null,
    });
  }, [hasLapelProfileAttr, rawSlot, garmentText, baseGeometry, itemIsHooded, hoodMode, hasCollaredTop, collarMode, hasNecktie]);
  const hasActiveCollarShader = collarLapelConfig.kind > 0;
  const collarLapelConfigRef = useRef(collarLapelConfig);
  collarLapelConfigRef.current = collarLapelConfig;

  const effectiveFilledTexture = (!isStandalone && wornFilledTexture) ? wornFilledTexture : filledTexture;
  const isSoftBustierDressGeo = Boolean(
    !isMale && rawSlot === 'dress' && baseGeometry?.userData?.isSoftBustierDress
  );
  const bustierMaskBodiceStartV = baseGeometry?.userData?.maskBodiceStartV ?? null;

  // For women's everyday sweetheart/bustier dresses, strip the fake margin-filled band
  // (floral tile / edge smear / center-dip filler) above the real bra-cup cutout contour
  // on the front texture only. Lower floral skirt and opaque strap sample rows stay intact.
  const bustierFrontTexture = useMemo(() => {
    if (!visible || !isSoftBustierDressGeo || typeof document === 'undefined') return null;
    const baseImg = effectiveFilledTexture?.image;
    if (!baseImg || !baseImg.width || !baseImg.height) return null;
    const hasClean = Boolean(cleanCropImgData && cleanCropImgData.data && cleanCropImgData.width && cleanCropImgData.height);
    if (!hasClean && (!cropCanvas || !cropCanvas.width || !cropCanvas.height)) return null;
    try {
      const effW = baseImg.width;
      const effH = baseImg.height;
      let srcData = hasClean ? cleanCropImgData.data : null;
      let srcW = hasClean ? cleanCropImgData.width : cropCanvas.width;
      let srcH = hasClean ? cleanCropImgData.height : cropCanvas.height;
      if (!srcData) {
        const sctx = cropCanvas.getContext?.('2d', { willReadFrequently: true });
        if (!sctx) return null;
        srcData = sctx.getImageData(0, 0, srcW, srcH).data;
      }

      const outCanvas = document.createElement('canvas');
      outCanvas.width = effW;
      outCanvas.height = effH;
      const octx = outCanvas.getContext?.('2d', { willReadFrequently: true });
      if (!octx) return null;
      octx.drawImage(baseImg, 0, 0, effW, effH);
      const outImg = octx.getImageData(0, 0, effW, effH);
      const outData = outImg.data;

      const yStart = Number.isFinite(bustierMaskBodiceStartV)
        ? Math.max(0, Math.min(effH - 1, Math.floor((1 - bustierMaskBodiceStartV) * effH)))
        : 0;
      const yMax = Math.min(effH, Math.ceil(effH * 0.30));
      let clearedCount = 0;

      for (let x = 0; x < effW; x++) {
        const sx = Math.min(srcW - 1, Math.floor((x * srcW) / effW));
        let clearedTop = false;
        for (let y = yStart; y < yMax; y++) {
          const sy = Math.min(srcH - 1, Math.floor((y * srcH) / effH));
          const sa = srcData[(sy * srcW + sx) * 4 + 3];
          if (sa >= 180) break;
          outData[(y * effW + x) * 4 + 3] = 0;
          clearedTop = true;
          clearedCount++;
        }
        // Also clear 1 guard pixel immediately above yStart when transparent in the original cutout
        // so bilinear filtering at v = dressVTop never bleeds margin filler back in (opaque straps stay solid).
        if (clearedTop && yStart > 0) {
          const syPrev = Math.min(srcH - 1, Math.floor(((yStart - 1) * srcH) / effH));
          const saPrev = srcData[(syPrev * srcW + sx) * 4 + 3];
          if (saPrev < 128) {
            outData[((yStart - 1) * effW + x) * 4 + 3] = 0;
          }
        }
      }

      // Strip narrow isolated vertical notch/spire artifacts inside the empty center sweetheart dip
      // (flanked by transparent pixels on both sides and centered within [0.36, 0.64]).
      // Broad bra cups and the merged bust bridge are way wider than 12% so they stay untouched.
      const maxNotchW = Math.max(6, Math.round(effW * 0.12));
      const dipMinX = Math.floor(effW * 0.36);
      const dipMaxX = Math.ceil(effW * 0.64);
      for (let y = yStart; y < yMax; y++) {
        let x = Math.max(1, dipMinX);
        const endX = Math.min(effW - 1, dipMaxX);
        while (x < endX) {
          if (outData[(y * effW + x) * 4 + 3] === 0) {
            x++;
            continue;
          }
          const runStart = x;
          while (x < effW && outData[(y * effW + x) * 4 + 3] > 0) x++;
          const runEnd = x;
          const runW = runEnd - runStart;
          const runCenter = 0.5 * (runStart + runEnd);
          const leftClear = runStart > 0 && outData[(y * effW + (runStart - 1)) * 4 + 3] === 0;
          const rightClear = runEnd < effW && outData[(y * effW + runEnd) * 4 + 3] === 0;
          if (
            leftClear &&
            rightClear &&
            runW <= maxNotchW &&
            runCenter >= effW * 0.36 &&
            runCenter <= effW * 0.64
          ) {
            for (let k = runStart; k < runEnd; k++) {
              outData[(y * effW + k) * 4 + 3] = 0;
            }
            clearedCount += runW;
          }
        }
      }

      if (clearedCount === 0) return null;
      octx.putImageData(outImg, 0, 0);
      const tex = new THREE.CanvasTexture(outCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 4;
      tex.needsUpdate = true;
      return tex;
    } catch {
      return null;
    }
  }, [visible, isSoftBustierDressGeo, bustierMaskBodiceStartV, effectiveFilledTexture, cleanCropImgData, cropCanvas]);

  useEffect(() => {
    return () => {
      bustierFrontTexture?.dispose?.();
    };
  }, [bustierFrontTexture]);

  const fallbackMaterials = useMemo(() => {
    const fallbackCol = dominantColor && dominantColor !== '#ffffff' && dominantColor !== '#222226' && dominantColor !== '#18181B' ? dominantColor : '#CBD5E1';
    const isCoreClothing =
      ['top', 'outerwear', 'dress', 'bottom'].includes(rawSlot) ||
      isSocksArchetype ||
      isCapeArchetype ||
      isJumpsuitArchetype ||
      isSwimwearArchetype;
    const owBias = isOverCoat ? -9 : (hasOverCoat ? -6 : -7);
    const slotBias = rawSlot === 'outerwear' ? owBias : (rawSlot === 'belt' ? -5 : (rawSlot === 'bottom' ? -4 : (shouldTuck ? -1 : -2)));
    const totalBias = slotBias - (renderOrderOffset || 0) * 2;
    const isConflictHighlightedOuter = Boolean(
      showConflictHighlight &&
      layeringConflict &&
      rawSlot === (layeringConflict.outer_role || 'outerwear')
    );
    const conflictEmissiveProps = isConflictHighlightedOuter
      ? { emissive: new THREE.Color('#f59e0b'), emissiveIntensity: 0.22 }
      : {};
    const baseProps = {
      roughness: pbrProps.roughness,
      metalness: pbrProps.metalness,
      envMapIntensity: pbrProps.envMapIntensity,
      side: THREE.DoubleSide,
      transparent: !isCoreClothing && !isOpaqueSlot,
      alphaTest: isOpaqueSlot ? 0 : 0.02,
      depthWrite: true,
      ...(isHijab ? { flatShading: false } : {}),
      polygonOffset: true,
      polygonOffsetFactor: totalBias,
      polygonOffsetUnits: totalBias,
      ...conflictEmissiveProps,
    };
    const isDarkShoe = Boolean(shoeTextures?.isDarkUpper);
    const isPatentShoe = Boolean(footwearSpec?.isPatent);
    const frontMap = (rawSlot === 'shoes'
      ? (shoeTextures?.upperTexture || effectiveFilledTexture || opaqueTexture || texture)
      : rawSlot === 'headwear'
        ? ((isHijab && hijabTexture) || headwearAtlasTexture || effectiveFilledTexture || opaqueTexture || texture)
        : (isCoreClothing || isJewelryNeckwearArchetype || ['top', 'outerwear', 'dress', 'bottom', 'bag', 'belt', 'necktie', 'watch', 'gloves', 'accessory'].includes(rawSlot))
          ? (bustierFrontTexture || effectiveFilledTexture || opaqueTexture || texture)
          : texture) || null;
    const frontCol = rawSlot === 'shoes'
      ? ((shoeTextures?.upperTexture || opaqueTexture || texture) ? '#FFFFFF' : (dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#94A3B8'))
      : rawSlot === 'bag'
        ? ((effectiveFilledTexture || opaqueTexture || texture) ? '#FFFFFF' : (bagLayout?.bodyColor || dominantColor || '#3b2f2a'))
        : rawSlot === 'gloves'
          ? (frontMap ? '#FFFFFF' : (gloveLayout?.dominantHex || dominantColor || '#4b5563'))
          : (frontMap ? '#FFFFFF' : dominantColor || '#CBD5E1');

    const frontMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      ...(bustierFrontTexture ? { transparent: false, alphaTest: 0.35 } : {}),
      ...(rawSlot === 'shoes' && isPatentShoe
        ? { roughness: 0.16, metalness: 0.14, envMapIntensity: 1.38 }
        : {}),
      color: frontCol,
      map: frontMap,
    });
    if (rawSlot === 'bag') {
      const bodyHex = bagLayout?.bodyColor || (dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#3b2f2a');
      const strapHex = bagLayout?.strapColor || bodyHex;
      const sideBackMap = backTexture || null;
      const bodyMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.max(0.45, pbrProps.roughness),
        metalness: 0.05,
        color: sideBackMap ? '#FFFFFF' : bodyHex,
        map: sideBackMap,
      });
      const strapMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.max(0.50, pbrProps.roughness),
        metalness: 0.04,
        color: strapHex,
        map: null,
      });
      const hardwareMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        color: bagSpec?.hardwareTone === 'gold' ? '#d4af37' : '#d8dde6',
        metalness: 0.90,
        roughness: 0.20,
        envMapIntensity: 1.45,
        map: null,
      });
      return [frontMat, bodyMat, strapMat, hardwareMat];
    }
    if (rawSlot === 'shoes') {
      const isSandal = footwearSpec?.kind === 'sandal';
      const isOxfordOrDark = Boolean(footwearSpec?.isDressOxford || isDarkShoe);
      const parseHexLum = (hex) => {
        if (typeof hex !== 'string') return null;
        const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        if (!m) return null;
        return 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16);
      };
      const footbedHex = shoeLayout?.footbedColor || dominantColor || shoeLayout?.soleColor || '#7a5238';
      let soleHex = shoeLayout?.soleColor || (isSandal ? '#4a3224' : isOxfordOrDark ? '#181a1f' : '#e2e4e8');
      if (isOxfordOrDark && (footwearSpec?.isDressOxford || isDarkShoe)) {
        const sLum = parseHexLum(soleHex);
        if (sLum != null && sLum > 195 && footwearSpec?.isDressOxford) {
          soleHex = '#181a1f';
        }
      }
      if (isSandal && soleHex.toLowerCase() === footbedHex.toLowerCase()) {
        const m = soleHex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
        if (m) {
          const dark = (hex) => Math.max(0, Math.round(parseInt(hex, 16) * 0.82)).toString(16).padStart(2, '0');
          soleHex = `#${dark(m[1])}${dark(m[2])}${dark(m[3])}`;
        }
      }
      const soleMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0,
        roughness: footwearSpec?.isDressOxford ? 0.36 : Math.max(0.58, pbrProps.roughness),
        metalness: footwearSpec?.isDressOxford ? 0.06 : 0.02,
        color: soleHex,
        map: null,
      });
      let resolvedLiningHex = isSandal ? footbedHex : (shoeLayout?.insoleColor || shoeLayout?.liningColor || '#1c1f26');
      if (!isSandal && isOxfordOrDark) {
        const lLum = parseHexLum(resolvedLiningHex);
        if (lLum != null && lLum > 72) {
          resolvedLiningHex = '#16181d';
        }
      }
      const liningMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: isSandal ? THREE.FrontSide : THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: isSandal ? 0.78 : 0.92,
        metalness: 0.0,
        color: resolvedLiningHex,
        map: null,
      });
      const tongueMap = shoeTextures?.tongueTexture || null;
      const tongueMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.max(0.56, pbrProps.roughness),
        metalness: 0.02,
        color: tongueMap ? '#FFFFFF' : (shoeLayout?.tongueColor || '#f2f3f5'),
        map: tongueMap,
      });
      return [frontMat, soleMat, liningMat, tongueMat];
    }
    if (rawSlot === 'gloves') {
      let liningHex = '#22262e';
      const cuffCol = gloveLayout?.cuffHex || gloveLayout?.dominantHex || dominantColor;
      const m = typeof cuffCol === 'string' && cuffCol.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
      if (m) {
        const shade = (hex) => Math.max(0, Math.round(parseInt(hex, 16) * 0.52)).toString(16).padStart(2, '0');
        liningHex = `#${shade(m[1])}${shade(m[2])}${shade(m[3])}`;
      }
      const gloveLiningMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: 0.92,
        metalness: 0.0,
        color: liningHex,
        map: null,
      });
      return [frontMat, gloveLiningMat];
    }
    if (rawSlot === 'belt') {
      const hardwareColorMap = {
        gold: '#d4af37',
        rose_gold: '#cf967e',
        gunmetal: '#4b5058',
        silver: '#d8dde6',
      };
      const resolvedTone = beltSpec?.explicitTone || beltLayout?.hardwareTone || 'silver';
      const resolvedHwHex = hardwareColorMap[resolvedTone] || beltLayout?.hardwareHex || '#d8dde6';
      const effectiveBeltStrapTexture = multiViewBeltStrapTexture || beltStrapTexture;
      const strapMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0,
        roughness: beltSpec?.isPatent ? 0.22 : (beltSpec?.isSuede ? 0.88 : 0.44),
        metalness: 0.04,
        envMapIntensity: beltSpec?.isPatent ? 1.15 : 0.85,
        color: effectiveBeltStrapTexture ? '#FFFFFF' : (beltLayout?.strapHex || fallbackCol),
        map: effectiveBeltStrapTexture || null,
      });
      const buckleHardwareMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.FrontSide,
        transparent: false,
        alphaTest: 0,
        color: resolvedHwHex,
        metalness: 0.92,
        roughness: 0.18,
        envMapIntensity: 1.55,
        map: null,
      });
      return [strapMat, buckleHardwareMat];
    }
    if (rawSlot === 'glasses') {
      const templeHex = dominantColor && dominantColor !== '#ffffff' && dominantColor !== '#CBD5E1'
        ? dominantColor
        : '#1f2329';
      const templeMat = new THREE.MeshStandardMaterial({
        ...baseProps,
        side: THREE.DoubleSide,
        transparent: false,
        alphaTest: 0,
        roughness: Math.min(0.42, pbrProps.roughness),
        metalness: Math.max(0.14, pbrProps.metalness),
        envMapIntensity: 1.25,
        color: templeHex,
        map: null,
      });
      return [frontMat, templeMat];
    }
    const resolvedBackMap = rawSlot === 'headwear' && ((isHijab && hijabTexture) || headwearAtlasTexture)
      ? ((isHijab && hijabTexture) || headwearAtlasTexture)
      : (backTexture || null);
    const backMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      color: resolvedBackMap ? '#FFFFFF' : fallbackCol,
      map: resolvedBackMap,
    });
    const resolvedFabricTileMap = (rawSlot === 'headwear' && isHijab && hijabTexture)
      ? hijabTexture
      : (fabricTileTexture || resolvedBackMap || frontMap);
    const fabricTileMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      color: resolvedFabricTileMap ? '#FFFFFF' : fallbackCol,
      map: resolvedFabricTileMap,
    });
    const resolvedCollarMap = itemIsHooded
      ? (hoodTexture || resolvedBackMap || resolvedFabricTileMap)
      : (collarTexture || resolvedFabricTileMap);
    const collarMat = new THREE.MeshStandardMaterial({
      ...baseProps,
      ...(itemIsHooded ? { shadowSide: THREE.BackSide } : {}),
      color: resolvedCollarMap ? '#FFFFFF' : fallbackCol,
      map: resolvedCollarMap,
    });
    if (hasActiveCollarShader) {
      attachCollarLapelShader(frontMat, collarLapelConfigRef.current);
      if (!itemIsHooded) {
        attachCollarLapelShader(collarMat, collarLapelConfigRef.current);
      }
    }
    return [frontMat, backMat, fabricTileMat, collarMat];
  }, [effectiveFilledTexture, bustierFrontTexture, opaqueTexture, texture, headwearAtlasTexture, hijabTexture, isHijab, multiViewBeltStrapTexture, backTexture, fabricTileTexture, collarTexture, hoodTexture, itemIsHooded, dominantColor, pbrProps, rawSlot, isOpaqueSlot, shouldTuck, shoeLayout, shoeTextures, footwearSpec, bagLayout, bagSpec, gloveLayout, beltLayout, beltSpec, beltStrapTexture, renderOrderOffset, layeringConflict, showConflictHighlight, hasActiveCollarShader, isOverCoat, hasOverCoat, isSocksArchetype, isCapeArchetype, isJumpsuitArchetype, isSwimwearArchetype, isJewelryNeckwearArchetype]);

  useEffect(() => {
    if (!hasActiveCollarShader) return;
    updateCollarLapelUniforms(fallbackMaterials[0], collarLapelConfig);
    if (!itemIsHooded) {
      updateCollarLapelUniforms(fallbackMaterials[3], collarLapelConfig);
    }
  }, [fallbackMaterials, hasActiveCollarShader, collarLapelConfig, itemIsHooded]);

  useEffect(() => {
    return () => {
      fallbackMaterials.forEach((m) => m?.dispose?.());
    };
  }, [fallbackMaterials]);

  if (!visible || !garment) return null;

  const isClothing =
    ['top', 'outerwear', 'dress', 'bottom'].includes(rawSlot) ||
    isSocksArchetype ||
    isCapeArchetype ||
    isJumpsuitArchetype ||
    isSwimwearArchetype;
  const isAccessory =
    !isClothing &&
    (isJewelryNeckwearArchetype ||
      [
        'belt',
        'glasses',
        'watch',
        'headwear',
        'gloves',
        'bag',
        'jewelry',
        'neckwear',
        'accessories',
        'necktie',
        'scarf',
        'bowtie',
        'necklace',
        'choker',
        'earrings',
        'bracelet',
        'ring',
        'accessory',
      ].includes(rawSlot));
  if (!textureReady && !isAccessory) return null;
  if (!isAccessory && !isClothing && !texture && !filledTexture && !opaqueTexture) return null;

  const renderOrder = resolveGarmentRenderOrder(rawSlot, garmentText, shouldTuck) + (Number.isFinite(renderOrderOffset) ? renderOrderOffset * 0.1 : 0);

  return (
    <>
      {heelGeometry && (
        <mesh geometry={heelGeometry} castShadow receiveShadow renderOrder={renderOrder}>
          <meshStandardMaterial
            color={dominantColor && dominantColor !== '#ffffff' ? dominantColor : '#1e293b'}
            roughness={0.35}
            metalness={0.12}
          />
        </mesh>
      )}
      {hardwareGeometry && (
        <mesh geometry={hardwareGeometry} castShadow receiveShadow renderOrder={renderOrder}>
          <meshStandardMaterial
            color={footwearSpec?.hardwareTone === 'brass' ? '#a8875a' : '#d8dde6'}
            metalness={0.90}
            roughness={footwearSpec?.hardwareTone === 'brass' ? 0.24 : 0.18}
            envMapIntensity={1.45}
          />
        </mesh>
      )}
      <mesh
        geometry={geometry}
        material={geometry?.groups?.length > 1 ? fallbackMaterials : fallbackMaterials[0]}
        castShadow
        receiveShadow
        renderOrder={renderOrder}
      />
    </>
  );
}

function StandaloneGarmentMesh(props) {
  // In standalone mode (Zara 3D garment studio), the human avatar is hidden.
  // Avoid loading the 18 MB avatar GLB over the network; garments render directly from their template/cutout.
  return <GarmentMeshCore {...props} morphField={null} />;
}

function AvatarFittedGarmentMesh(props) {
  // Only download & build the 18 MB avatar morph field when the avatar is actually shown
  const { scene: avatarScene } = useGLTF(props.isMale ? MALE_GLB_URL : FEMALE_GLB_URL);
  const morphField = useMemo(() => buildAvatarMorphField(avatarScene, { isMale: Boolean(props.isMale) }), [avatarScene, props.isMale]);
  return <GarmentMeshCore {...props} morphField={morphField} />;
}

export default function GarmentMesh3D(props) {
  const isStandalone = Boolean(props.standaloneMode || !props.showAvatar);
  if (isStandalone) {
    return <StandaloneGarmentMesh {...props} />;
  }
  return <AvatarFittedGarmentMesh {...props} />;
}
