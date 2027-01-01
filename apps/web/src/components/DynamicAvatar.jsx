import React, { Suspense, useMemo, useEffect, useRef, useState, useCallback } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isMaleGender } from '@/lib/gender';

import { normalizeMaleAvatarScene } from '@/lib/avatarPosture';
import { attachModernUnderwearShader } from '@/lib/avatarUnderwearShader';
import {
  buildHairStyleAddonGroup,
  computeHairAddonTransform,
  disposeHairStyleAddonGroup,
} from '@/lib/avatarHairBuilder3D';

import {
  CANONICAL_MALE_SNAPSHOT_URL,
  CANONICAL_FEMALE_SNAPSHOT_URL,
  clamp01,
  getFullAvatarAnatomy,
  getDefaultAvatarAnatomy,
  warpDefaultAvatarPoint,
  getAvatarGeometry,
  getDefaultAvatarHair,
  resolveHairProperties,
  computeMorphInfluences,
} from '@/lib/avatarAnatomyHelpers';
import { bakeAvatarMorphTargets, enforceHairScalpClearance } from '@/lib/avatarAnatomyMath';
export {
  CANONICAL_MALE_SNAPSHOT_URL,
  CANONICAL_FEMALE_SNAPSHOT_URL,
  clamp01,
  getFullAvatarAnatomy,
  getDefaultAvatarAnatomy,
  warpDefaultAvatarPoint,
  getAvatarGeometry,
  getDefaultAvatarHair,
  resolveHairProperties,
  computeMorphInfluences,
};

const MALE_GLB_URL = '/models/avatar_male_1.glb?v=mblab4';
const FEMALE_GLB_URL = '/models/avatar_female_1.glb?v=mblab4';

// Cache rendered 3D WebGL snapshots (`data:image/png;base64,...`) keyed by avatar signature
// so grids with 40+ Saved Outfit cards can render the 3D avatar instantaneously without
// exceeding the browser's 8-16 active WebGL context limit.
export const SNAPSHOT_STORAGE_PREFIX = 'avatar_snap_v15_';
const MAX_LOCAL_SNAPSHOTS = 2;

function purgeLegacySnapshots(storage) {
  if (!storage) return;
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const k = storage.key(i);
      if (k && k.startsWith('avatar_snap_') && !k.startsWith(SNAPSHOT_STORAGE_PREFIX)) {
        storage.removeItem(k);
      }
    }
  } catch {}
}

// Purge any stale pre-spread or legacy avatar snapshots from previous versions
if (typeof window !== 'undefined') {
  purgeLegacySnapshots(window.sessionStorage);
  purgeLegacySnapshots(window.localStorage);
}

const rendered3DAvatarSnapshotCache = new Map();
export const snapshotSubscribers = new Set();
const slotReleaseSubscribers = new Set();
let activeWebGLCanvasCount = 0;
const MAX_CONCURRENT_WEBGL_CANVASES = 2;
let openStudioOverlayCount = 0;
const studioOverlaySubscribers = new Set();

if (typeof window !== 'undefined') {
  window.addEventListener('dressapp:3d-studio-state', (e) => {
    const isOpen = Boolean(e?.detail?.open);
    openStudioOverlayCount = Math.max(0, openStudioOverlayCount + (isOpen ? 1 : -1));
    studioOverlaySubscribers.forEach((cb) => {
      try {
        cb(openStudioOverlayCount > 0);
      } catch {}
    });
  });
}

/**
 * Checks if the WebGL canvas has drawn non-transparent pixels at the center of the frame.
 * Prevents blank transparent frames from being captured as snapshots.
 */
function isCanvasFrameRendered(gl) {
  try {
    const glCtx = gl?.getContext ? gl.getContext() : gl;
    if (!glCtx || typeof glCtx.readPixels !== 'function') return false;
    const w = glCtx.drawingBufferWidth || gl?.drawingBufferWidth || 200;
    const h = glCtx.drawingBufferHeight || gl?.drawingBufferHeight || 450;
    const pixel = new Uint8Array(4);
    // Sample multiple anatomical points across head, chest, torso, and legs
    const samplePoints = [
      [Math.floor(w * 0.5), Math.floor(h * 0.35)], // chest
      [Math.floor(w * 0.5), Math.floor(h * 0.45)], // torso / waist
      [Math.floor(w * 0.5), Math.floor(h * 0.20)], // head
      [Math.floor(w * 0.42), Math.floor(h * 0.60)], // left thigh
      [Math.floor(w * 0.58), Math.floor(h * 0.60)], // right thigh
    ];
    for (const [px, py] of samplePoints) {
      glCtx.readPixels(px, py, 1, 1, glCtx.RGBA, glCtx.UNSIGNED_BYTE, pixel);
      if (pixel[3] > 30) return true;
    }
    return false;
  } catch {
    return false;
  }
}

class Avatar3DErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error) {
    console.warn('[Avatar3D] WebGL render fallback to canonical snapshot:', error);
    this.props.onError?.();
  }
  render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

function persistSnapshotToLocalStorage(storageKey, dataUrl) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const writeWithEviction = () => {
    const keys = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(SNAPSHOT_STORAGE_PREFIX) && k !== storageKey) {
        keys.push(k);
      }
    }
    while (keys.length >= MAX_LOCAL_SNAPSHOTS) {
      const oldestKey = keys.shift();
      if (oldestKey) window.localStorage.removeItem(oldestKey);
    }
    window.localStorage.setItem(storageKey, dataUrl);
  };
  try {
    writeWithEviction();
  } catch {
    // QuotaExceededError fallback: remove all other avatar snapshots and retry once
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith(SNAPSHOT_STORAGE_PREFIX)) {
          window.localStorage.removeItem(k);
        }
      }
      window.localStorage.setItem(storageKey, dataUrl);
    } catch {}
  }
}

export function getCachedSnapshot(sig, _isMale = false) {
  if (sig && rendered3DAvatarSnapshotCache.has(sig)) {
    const cached = rendered3DAvatarSnapshotCache.get(sig);
    if (cached && cached.length > 8000) {
      return cached;
    }
  }
  if (typeof window !== 'undefined' && sig) {
    const storageKey = SNAPSHOT_STORAGE_PREFIX + sig;
    try {
      const storedSession = window.sessionStorage?.getItem(storageKey);
      if (storedSession && storedSession.length > 8000) {
        rendered3DAvatarSnapshotCache.set(sig, storedSession);
        return storedSession;
      }
    } catch {}
    try {
      const storedLocal = window.localStorage?.getItem(storageKey);
      if (storedLocal && storedLocal.length > 8000) {
        rendered3DAvatarSnapshotCache.set(sig, storedLocal);
        try {
          window.sessionStorage?.setItem(storageKey, storedLocal);
        } catch {}
        return storedLocal;
      }
    } catch {}
  }
  // Never flash the generic curly-black-hair canonical image on a cache miss when WebGL can render.
  return null;
}

function notifySnapshotSubscribers(sig, dataUrl) {
  rendered3DAvatarSnapshotCache.set(sig, dataUrl);
  if (typeof window !== 'undefined') {
    const storageKey = SNAPSHOT_STORAGE_PREFIX + sig;
    try {
      window.sessionStorage?.setItem(storageKey, dataUrl);
    } catch {}
    persistSnapshotToLocalStorage(storageKey, dataUrl);
  }
  snapshotSubscribers.forEach((cb) => {
    try {
      cb(sig, dataUrl);
    } catch {
      /* ignore */
    }
  });
}

function notifySlotReleased() {
  for (const cb of slotReleaseSubscribers) {
    try {
      if (activeWebGLCanvasCount < MAX_CONCURRENT_WEBGL_CANVASES) {
        cb();
      }
    } catch {
      /* ignore */
    }
  }
}



/**
 * Locks the Three.js OrthographicCamera to the 200:450 anatomical coordinate frame
 * regardless of the DOM canvas container's aspect ratio, preventing horizontal or vertical distortion.
 */
function ResponsiveOrthoCamera() {
  const { camera, size } = useThree();

  const syncCamera = useCallback(() => {
    if (!camera || !camera.isOrthographicCamera) return;
    const targetAspect = 200 / 450;
    const width = size?.width || 200;
    const height = size?.height || 450;
    const currentAspect = width / (height || 1);

    let left = -100;
    let right = 100;
    let top = 225;
    let bottom = -225;

    if (currentAspect > targetAspect) {
      // Wider container -> expand left & right to maintain exact 1:1 isometric pixel ratio
      const halfWidth = 225 * currentAspect;
      left = -halfWidth;
      right = halfWidth;
    } else {
      // Taller container -> expand top & bottom
      const halfHeight = 100 / (currentAspect || targetAspect);
      top = halfHeight;
      bottom = -halfHeight;
    }

    const isMatrixInvalid =
      !camera?.projectionMatrix?.elements ||
      !Number.isFinite(camera.projectionMatrix.elements[0]) ||
      !Number.isFinite(camera.projectionMatrix.elements[5]);

    const isBoundsChanged =
      Math.abs((camera.left || 0) - left) > 0.001 ||
      Math.abs((camera.right || 0) - right) > 0.001 ||
      Math.abs((camera.top || 0) - top) > 0.001 ||
      Math.abs((camera.bottom || 0) - bottom) > 0.001;

    if (isMatrixInvalid || isBoundsChanged) {
      camera.manual = true;
      camera.left = left;
      camera.right = right;
      camera.top = top;
      camera.bottom = bottom;
      if (typeof camera.updateProjectionMatrix === 'function') {
        camera.updateProjectionMatrix();
      }
    }
  }, [camera, size?.width, size?.height]);

  useEffect(() => {
    if (camera?.isOrthographicCamera && typeof camera.updateProjectionMatrix === 'function') {
      camera.updateProjectionMatrix();
    }
    syncCamera();
  }, [camera, syncCamera]);

  // Recalculate orthographic bounds when the container size changes
  useEffect(() => {
    if (camera?.isOrthographicCamera) {
      camera.manual = true;
    }
    syncCamera();
  }, [camera, size?.width, size?.height, syncCamera]);

  useFrame(() => {
    // Only touch the camera in the frame loop if its projection matrix became invalid
    if (
      camera?.isOrthographicCamera &&
      (!camera?.projectionMatrix?.elements ||
        !Number.isFinite(camera.projectionMatrix.elements[0]) ||
        !Number.isFinite(camera.projectionMatrix.elements[5]))
    ) {
      syncCamera();
    }
  });

  return null;
}

/**
 * Synchronously applies skin color, hair color/roughness, eye/nail shaders,
 * undergarments, and morph target influences to an avatar GLTF scene clone.
 */
export function applyAvatarAppearance(scene, {
  skinColor,
  hairProps,
  isMale = false,
  morphInfluences = {},
  castShadow = true,
  receiveShadow = true,
} = {}) {
  if (!scene) return;

  const rawSkin = skinColor || '#E0AC69';
  const activeSkin = String(rawSkin).trim().toLowerCase() === '#9ca3af' ? '#E0AC69' : rawSkin;
  const skinThreeColor = new THREE.Color(activeSkin);
  const nailColor = skinThreeColor.clone().lerp(new THREE.Color('#F5CAC3'), 0.35);
  const activeHairColor = hairProps?.color || (isMale ? '#181412' : '#3B2316');
  const activeHairRoughness = hairProps?.roughness ?? (isMale ? 0.48 : 0.38);
  const activeHairMetalness = hairProps?.metalness ?? 0.04;

  scene.traverse((node) => {
    if (!node.isMesh) return;

    node.castShadow = castShadow;
    node.receiveShadow = receiveShadow;

    const mats = Array.isArray(node.material) ? node.material : (node.material ? [node.material] : []);
    let nodeCastsShadow = false;
    let nodeReceivesShadow = false;
    mats.forEach((mat) => {
      if (!mat) return;
      if ('transmission' in mat && mat.transmission > 0) {
        mat.transmission = 0;
        if ('thickness' in mat) mat.thickness = 0;
        mat.needsUpdate = true;
      }
      const matName = String(mat.name || '').toLowerCase();
      if (matName.includes('skin')) {
        if (node.geometry?.attributes?.position && !node.geometry.attributes.aRestPosition) {
          node.geometry.setAttribute('aRestPosition', node.geometry.attributes.position);
        }
        mat.color.copy(skinThreeColor);
        mat.roughness = 0.52;
        mat.metalness = 0.04;
        mat.side = THREE.FrontSide;
        nodeCastsShadow = castShadow;
        nodeReceivesShadow = receiveShadow;
        attachModernUnderwearShader(mat, { isMale });
        mat.needsUpdate = true;
      } else if (matName.includes('nails')) {
        mat.color.copy(nailColor);
        mat.roughness = 0.35;
        mat.metalness = 0.05;
        mat.side = THREE.FrontSide;
        mat.needsUpdate = true;
      } else if (matName.includes('generic')) {
        if (node.geometry?.attributes?.position && !node.geometry.attributes.aRestPosition) {
          node.geometry.setAttribute('aRestPosition', node.geometry.attributes.position);
        }
        // Match avatar skin base so MBLab's bat-wing mesh seam vanishes, while the GPU
        // fragment pass renders modern bikini briefs (and female bikini top) smoothly across skin+generic.
        mat.color.copy(skinThreeColor);
        mat.roughness = 0.52;
        mat.metalness = 0.04;
        mat.side = THREE.FrontSide;
        nodeCastsShadow = castShadow;
        nodeReceivesShadow = receiveShadow;
        attachModernUnderwearShader(mat, { isMale });
        mat.needsUpdate = true;
      } else if (matName.includes('cornea')) {
        mat.transparent = true;
        mat.opacity = 0.18;
        mat.roughness = 0.05;
        mat.depthWrite = false;
        mat.side = THREE.FrontSide;
        if ('transmission' in mat) mat.transmission = 0;
        if ('thickness' in mat) mat.thickness = 0;
        mat.needsUpdate = true;
      } else if (matName.includes('iris')) {
        mat.color.set('#4A6B82');
        mat.roughness = 0.15;
        mat.side = THREE.FrontSide;
        mat.needsUpdate = true;
      } else if (matName.includes('pupil')) {
        mat.color.set('#090A0F');
        mat.roughness = 0.1;
        mat.side = THREE.FrontSide;
        mat.needsUpdate = true;
      } else if (matName.includes('human_eyes')) {
        mat.color.set('#F8FAFC');
        mat.roughness = 0.15;
        mat.side = THREE.FrontSide;
        mat.needsUpdate = true;
      } else if (matName.includes('eyelash')) {
        mat.color.set('#1E1B18');
        mat.transparent = true;
        mat.opacity = 0.85;
        mat.side = THREE.DoubleSide;
        mat.needsUpdate = true;
      } else if (matName.includes('hair')) {
        mat.color.set(activeHairColor);
        mat.roughness = activeHairRoughness;
        mat.metalness = activeHairMetalness;
        mat.transparent = false;
        mat.opacity = 1.0;
        mat.depthWrite = true;
        mat.depthTest = true;
        mat.alphaTest = 0;
        mat.side = THREE.DoubleSide;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2;
        mat.polygonOffsetUnits = -2;
        nodeCastsShadow = castShadow;
        mat.needsUpdate = true;
      } else if (matName.includes('teeth')) {
        mat.color.set('#F8F5F0');
        mat.roughness = 0.2;
        mat.side = THREE.FrontSide;
        mat.needsUpdate = true;
      } else if (matName.includes('tongue')) {
        mat.color.set('#B85D65');
        mat.roughness = 0.5;
        mat.side = THREE.FrontSide;
        mat.needsUpdate = true;
      } else {
        nodeCastsShadow = castShadow;
        nodeReceivesShadow = receiveShadow;
      }
    });
    node.castShadow = nodeCastsShadow;
    node.receiveShadow = nodeReceivesShadow;

    // Apply body + hair morph target influences (resetting inactive targets to 0)
    const dict = node.morphTargetDictionary;
    const influences = node.morphTargetInfluences;
    if (dict && influences && morphInfluences) {
      for (let i = 0; i < influences.length; i += 1) {
        influences[i] = 0;
      }
      Object.entries(morphInfluences).forEach(([targetName, val]) => {
        const idx = dict[targetName] ?? dict[`${targetName} `];
        if (idx !== undefined && idx < influences.length) {
          influences[idx] = val;
        }
      });
    }
  });
}

function Realistic3DAvatarMesh({
  isMale,
  skinColor,
  hairProps,
  morphInfluences,
  height,
  signature,
  interactive = false,
  rotationRef,
  onFrameReady,
}) {
  const modelUrl = isMale ? MALE_GLB_URL : FEMALE_GLB_URL;
  const { scene } = useGLTF(modelUrl);
  const { gl, scene: threeScene, camera } = useThree();
  const groupRef = useRef(null);
  const frameReadyNotifiedRef = useRef(false);
  const originalGeomMapRef = useRef(new WeakMap());
  const originalMorphDictMapRef = useRef(new WeakMap());

  const { clonedScene, bakedHairBox } = useMemo(() => {
    if (!scene) return { clonedScene: null, bakedHairBox: null };
    if (isMale) {
      normalizeMaleAvatarScene(scene, true);
    }
    const clone = scene.clone(true);
    const origGeomMap = originalGeomMapRef.current;
    const origMorphDictMap = originalMorphDictMapRef.current;
    clone.traverse((node) => {
      if (node.isMesh && node.material) {
        if (Array.isArray(node.material)) {
          node.material = node.material.map((m) => (m ? m.clone() : m));
        } else {
          node.material = node.material.clone();
        }
      }
      if (node.isMesh && node.geometry) {
        origGeomMap.set(node, node.geometry);
        origMorphDictMap.set(
          node,
          node.morphTargetDictionary ? { ...node.morphTargetDictionary } : null
        );
      }
    });

    // Synchronously apply appearance on clone so frame 0 is never unstyled
    applyAvatarAppearance(clone, {
      skinColor,
      hairProps,
      isMale,
      morphInfluences,
      castShadow: false,
      receiveShadow: false,
    });

    // Bake active morph target deltas directly into static buffers and strip `morphAttributes`
    // so Three.js uses the lightweight non-morphed vertex shader every frame during 360° rotation.
    let nextHairBox = null;
    clone.traverse((node) => {
      const original = origGeomMap.get(node);
      if (!node.isMesh || !original?.attributes?.position) return;
      const matName = Array.isArray(node.material)
        ? node.material.map((m) => (m?.name || '').toLowerCase()).join(' ')
        : (node.material?.name || '').toLowerCase();
      const isHairNode = (matName.includes('hair') || (node.name || '').toLowerCase().includes('hair')) && !matName.includes('skin');
      const hasMorphAttributes = Boolean(
        original.morphAttributes &&
        ((original.morphAttributes.position?.length || 0) > 0 ||
          (original.morphAttributes.normal?.length || 0) > 0)
      );
      if (hasMorphAttributes || isHairNode) {
        const savedDict = origMorphDictMap.get(node);
        const bakedGeo = bakeAvatarMorphTargets(original, savedDict, morphInfluences, {
          postCloneTransform: isHairNode
            ? (geo) => enforceHairScalpClearance(geo, isMale, node.name, matName)
            : null,
        });
        if (bakedGeo) {
          node.geometry = bakedGeo;
          node.morphTargetInfluences = undefined;
          node.morphTargetDictionary = undefined;
        }
      }
      if (isHairNode && node.visible && node.geometry?.attributes?.position) {
        node.geometry.computeBoundingBox?.();
        if (node.geometry.boundingBox) {
          nextHairBox = node.geometry.boundingBox.clone();
        }
      }
    });

    return { clonedScene: clone, bakedHairBox: nextHairBox };
  }, [scene, skinColor, hairProps, isMale, morphInfluences]);

  // Dispose cloned materials and baked geometries when rebuilt or unmounted
  useEffect(() => {
    const origGeomMap = originalGeomMapRef.current;
    return () => {
      if (!clonedScene) return;
      clonedScene.traverse((node) => {
        if (!node.isMesh) return;
        const original = origGeomMap.get(node);
        if (node.geometry && original && node.geometry !== original) {
          node.geometry.dispose?.();
        }
        if (node.material) {
          if (Array.isArray(node.material)) {
            node.material.forEach((m) => m?.dispose?.());
          } else {
            node.material?.dispose?.();
          }
        }
      });
    };
  }, [clonedScene]);

  // Position & scale model in the [-100..100, -225..225] orthographic frustum (matching 200x450 SVG viewBox)
  const transform = useMemo(() => {
    const defaultH = isMale ? 178 : 168;
    const numH = Math.max(130, Math.min(215, Number(height) || defaultH));
    const baseModelHeightM = isMale ? 1.7877 : 1.6873;
    const baseModelYMinM = -0.0061;
    const defaultSvgHeight = 360 * (defaultH / 170.0);
    const targetSvgHeight = 360 * (numH / 170.0);
    const yHeadTopSvg = (450 - targetSvgHeight) / 2 + 10;
    const yFeetSvg = yHeadTopSvg + targetSvgHeight;

    // Convert SVG yFeet (0 at top, 450 at bottom) to Three.js Ortho Y (+225 at top, -225 at bottom)
    const yBottomThree = 225 - yFeetSvg;

    // Account for height morph target vertical expansion so total rendered height matches targetSvgHeight
    const morphUniformRatio =
      1 +
      (morphInfluences?.tall || 0) * (isMale ? 0.334 : 0.247) -
      (morphInfluences?.short || 0) * (isMale ? 0.230 : 0.241);
    const morphHeightRatio =
      morphUniformRatio +
      (morphInfluences?.legs_long || 0) * 0.13 -
      (morphInfluences?.legs_short || 0) * 0.06;

    const scaleY = targetSvgHeight / (baseModelHeightM * Math.max(0.75, morphHeightRatio));
    const scaleXZ = defaultSvgHeight / (baseModelHeightM * Math.max(0.75, morphUniformRatio));

    return {
      scale: [scaleXZ, scaleY, scaleXZ],
      position: [0, yBottomThree - baseModelYMinM * scaleY, 0],
    };
  }, [height, isMale, morphInfluences]);

  // Ensure projection matrix validity, notify frame readiness, and capture non-interactive snapshot.
  // Appearance & morph baking are already applied synchronously inside the `clonedScene` useMemo,
  // avoiding a redundant `mat.needsUpdate = true` pass on all 11 materials.
  useEffect(() => {
    if (!clonedScene) return;

    if (
      camera?.isOrthographicCamera &&
      (!camera?.projectionMatrix?.elements ||
        !Number.isFinite(camera.projectionMatrix.elements[0]) ||
        !Number.isFinite(camera.projectionMatrix.elements[5]))
    ) {
      if (typeof camera.updateProjectionMatrix === 'function') {
        camera.updateProjectionMatrix();
      }
    }

    if (!interactive && gl && threeScene && camera && isCanvasFrameRendered(gl) && !frameReadyNotifiedRef.current) {
      frameReadyNotifiedRef.current = true;
      onFrameReady?.();
    }

    if (signature && !interactive && !rendered3DAvatarSnapshotCache.has(signature) && gl && threeScene && camera) {
      let cancelled = false;
      let attempts = 0;
      let rafId = null;
      let timerId = null;

      const tryCaptureSnapshot = () => {
        if (cancelled || rendered3DAvatarSnapshotCache.has(signature)) return;
        attempts += 1;
        try {
          if (camera.isOrthographicCamera) {
            camera.manual = true;
            camera.left = -100;
            camera.right = 100;
            camera.top = 225;
            camera.bottom = -225;
            camera.near = 0.1;
            camera.far = 1000;
            camera.position.set(0, 0, 300);
            camera.zoom = 1;
            camera.lookAt(0, 0, 0);
            camera.updateProjectionMatrix();
          }
          if (groupRef.current) groupRef.current.rotation.y = 0;
          gl.render(threeScene, camera);
          if (isCanvasFrameRendered(gl)) {
            if (!frameReadyNotifiedRef.current) {
              frameReadyNotifiedRef.current = true;
              onFrameReady?.();
            }
            const dataUrl = gl.domElement?.toDataURL?.('image/png');
            if (dataUrl && dataUrl.length > 8000) {
              notifySnapshotSubscribers(signature, dataUrl);
              return;
            }
          }
        } catch {
          /* ignore snapshot error in restricted contexts */
        }
        if (attempts < 60 && !cancelled) {
          rafId = requestAnimationFrame(tryCaptureSnapshot);
        } else if (attempts >= 60 && !cancelled) {
          notifySlotReleased();
        }
      };

      timerId = setTimeout(() => {
        rafId = requestAnimationFrame(tryCaptureSnapshot);
      }, 16);

      return () => {
        cancelled = true;
        if (timerId) clearTimeout(timerId);
        if (rafId) cancelAnimationFrame(rafId);
      };
    }
  }, [clonedScene, skinColor, hairProps, isMale, morphInfluences, signature, gl, threeScene, camera, transform, interactive, onFrameReady]);

  const frameCountRef = useRef(0);
  const interactiveFramesRef = useRef(0);
  useEffect(() => {
    frameCountRef.current = 0;
  }, [signature]);

  useFrame(() => {
    // Apply live interactive drag rotation directly via ref — zero React re-renders during drag
    if (groupRef.current && rotationRef) {
      const targetRot = rotationRef.current || 0;
      if (Math.abs(groupRef.current.rotation.y - targetRot) > 1e-5) {
        groupRef.current.rotation.y = targetRot;
      }
    }

    if (
      camera?.isOrthographicCamera &&
      (!camera?.projectionMatrix?.elements ||
        !Number.isFinite(camera.projectionMatrix.elements[0]) ||
        !Number.isFinite(camera.projectionMatrix.elements[5]))
    ) {
      if (typeof camera.updateProjectionMatrix === 'function') {
        camera.updateProjectionMatrix();
      }
    }
    if (!frameReadyNotifiedRef.current) {
      if (interactive) {
        // Never call gl.readPixels() in interactive mode: preserveDrawingBuffer is false,
        // so Firefox returns alpha=0 forever and stalls the shared GPU process 5x/frame.
        interactiveFramesRef.current += 1;
        if (interactiveFramesRef.current >= 2) {
          frameReadyNotifiedRef.current = true;
          onFrameReady?.();
        }
      } else if (isCanvasFrameRendered(gl)) {
        frameReadyNotifiedRef.current = true;
        onFrameReady?.();
      }
    }
    // Snapshots are NEVER captured while interactive (user is actively interacting with the live 3D avatar)
    if (interactive || !signature || rendered3DAvatarSnapshotCache.has(signature)) return;
    frameCountRef.current += 1;
    if (frameCountRef.current >= 2 && frameCountRef.current <= 40) {
      try {
        if (isCanvasFrameRendered(gl)) {
          const dataUrl = gl.domElement?.toDataURL?.('image/png');
          if (dataUrl && dataUrl.length > 8000) {
            notifySnapshotSubscribers(signature, dataUrl);
          }
        }
      } catch {}
    }
  });

  const hairAddonGroup = useMemo(() => {
    const mode = hairProps?.styleAddon;
    if (!mode || mode === 'none') return null;
    const { anchor, scale } = computeHairAddonTransform(bakedHairBox, isMale, morphInfluences);
    return buildHairStyleAddonGroup({
      styleAddon: mode,
      lengthBucket: hairProps?.lengthBucket || 'medium',
      textureType: hairProps?.textureType || 'straight',
      color: hairProps?.color,
      roughness: hairProps?.roughness,
      metalness: hairProps?.metalness,
      isMale,
      anchor,
      scale,
      castShadow: false,
      receiveShadow: false,
    });
  }, [
    hairProps?.styleAddon,
    hairProps?.lengthBucket,
    hairProps?.textureType,
    hairProps?.color,
    hairProps?.roughness,
    hairProps?.metalness,
    bakedHairBox,
    isMale,
    morphInfluences,
  ]);

  useEffect(() => {
    return () => {
      disposeHairStyleAddonGroup(hairAddonGroup);
    };
  }, [hairAddonGroup]);

  if (!clonedScene) return null;

  return (
    <group
      ref={groupRef}
      position={transform.position}
      scale={transform.scale}
      rotation={[0, rotationRef?.current || 0, 0]}
    >
      <primitive object={clonedScene} />
      {hairAddonGroup ? <primitive object={hairAddonGroup} /> : null}
    </group>
  );
}

export default function DynamicAvatar({
  height = 170,
  shoulders = 40,
  chest = 90,
  waist = 72,
  hip = 96,
  armLength = 60,
  inseam = 78,
  footLength = 24.5,
  gender = 'female',
  skinColor = '#D9A17C',
  hair = {},
  shapeParams = {},
  className = '',
  showGuideLines = false,
  interactive = false,
  children
}) {
  const { t } = useTranslation();
  const isMale = isMaleGender(gender);

  const anatomy = useMemo(
    () =>
      getFullAvatarAnatomy({
        height,
        shoulders,
        chest,
        waist,
        hip,
        armLength,
        inseam,
        footLength,
        gender,
      }),
    [height, shoulders, chest, waist, hip, armLength, inseam, footLength, gender]
  );

  const hairProps = useMemo(
    () => resolveHairProperties(hair, isMale),
    [hair, isMale]
  );

  const morphInfluences = useMemo(
    () =>
      computeMorphInfluences({
        height,
        shoulders,
        chest,
        waist,
        hip,
        armLength,
        inseam,
        isMale,
        shapeParams,
        hair,
      }),
    [height, shoulders, chest, waist, hip, armLength, inseam, isMale, shapeParams, hair]
  );

  const rawSkinColor = skinColor || '#E0AC69';
  const activeSkinColor = String(rawSkinColor).trim().toLowerCase() === '#9ca3af' ? '#E0AC69' : rawSkinColor;
  const canUseWebGL = typeof window !== 'undefined' && typeof WebGLRenderingContext !== 'undefined';

  const avatarSignature = useMemo(() => {
    const morphKey = Object.entries(morphInfluences)
      .map(([k, v]) => `${k}:${Number(v || 0).toFixed(2)}`)
      .join('|');
    return `v11_prop_${isMale ? 'M' : 'F'}_${activeSkinColor}_${hairProps.color}_${hairProps.roughness}_${hairProps.styleAddon || 'none'}_${hairProps.lengthBucket || 'medium'}_${hairProps.textureType || 'straight'}_${Number(height) || 170}_${morphKey}`;
  }, [
    isMale,
    activeSkinColor,
    hairProps.color,
    hairProps.roughness,
    hairProps.styleAddon,
    hairProps.lengthBucket,
    hairProps.textureType,
    height,
    morphInfluences,
  ]);

  const [snapshotUrl, setSnapshotUrl] = useState(
    () => getCachedSnapshot(avatarSignature, isMale)
  );
  const [canMountWebGL, setCanMountWebGL] = useState(false);
  const [isWebGLFrameReady, setIsWebGLFrameReady] = useState(false);
  const [hasWebGLError, setHasWebGLError] = useState(false);
  const acquiredSlotRef = useRef(false);

  const [isAvatarRotated, setIsAvatarRotated] = useState(false);
  const [isStudioOverlayOpen, setIsStudioOverlayOpen] = useState(() => openStudioOverlayCount > 0);
  const avatarRotationRef = useRef(0);
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startRotRef = useRef(0);

  useEffect(() => {
    const onStudioChange = (open) => {
      setIsStudioOverlayOpen(Boolean(open));
    };
    studioOverlaySubscribers.add(onStudioChange);
    return () => {
      studioOverlaySubscribers.delete(onStudioChange);
    };
  }, []);

  const canvasDpr = useMemo(
    () => [1, typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1],
    []
  );
  const canvasCameraProps = useMemo(
    () => ({
      manual: true,
      left: -100,
      right: 100,
      top: 225,
      bottom: -225,
      near: 0.1,
      far: 1000,
      position: [0, 0, 300],
      zoom: 1,
    }),
    []
  );
  const canvasGlProps = useMemo(
    () => ({
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: !interactive,
    }),
    [interactive]
  );

  const handleAvatarPointerDown = useCallback((e) => {
    if (!interactive) return;
    isDraggingRef.current = true;
    startXRef.current = e.clientX ?? 0;
    startRotRef.current = avatarRotationRef.current;
    if (e.currentTarget?.setPointerCapture && e.pointerId !== undefined) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
    }
  }, [interactive]);

  const handleAvatarPointerMove = useCallback((e) => {
    if (!interactive || !isDraggingRef.current) return;
    const clientX = e.clientX ?? 0;
    const deltaX = clientX - startXRef.current;
    // Map ~220px horizontal drag across avatar card to 360° (2*PI) rotation
    const newRot = startRotRef.current + (deltaX / 220) * Math.PI * 2;
    avatarRotationRef.current = newRot;
    const rotatedNow = Math.abs(newRot) > 0.05;
    setIsAvatarRotated((prev) => (prev === rotatedNow ? prev : rotatedNow));
  }, [interactive]);

  const handleAvatarPointerUp = useCallback((e) => {
    if (!interactive) return;
    isDraggingRef.current = false;
    if (e.currentTarget?.releasePointerCapture && e.pointerId !== undefined) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
    }
  }, [interactive]);

  const handleTouchStart = useCallback((e) => {
    if (!interactive || !e.touches || !e.touches[0]) return;
    isDraggingRef.current = true;
    startXRef.current = e.touches[0].clientX;
    startRotRef.current = avatarRotationRef.current;
  }, [interactive]);

  const handleTouchMove = useCallback((e) => {
    if (!interactive || !isDraggingRef.current || !e.touches || !e.touches[0]) return;
    const clientX = e.touches[0].clientX;
    const deltaX = clientX - startXRef.current;
    const newRot = startRotRef.current + (deltaX / 220) * Math.PI * 2;
    avatarRotationRef.current = newRot;
    const rotatedNow = Math.abs(newRot) > 0.05;
    setIsAvatarRotated((prev) => (prev === rotatedNow ? prev : rotatedNow));
  }, [interactive]);

  const handleTouchEnd = useCallback(() => {
    if (!interactive) return;
    isDraggingRef.current = false;
  }, [interactive]);

  const handleResetRotation = useCallback((e) => {
    e?.stopPropagation?.();
    avatarRotationRef.current = 0;
    setIsAvatarRotated(false);
  }, []);

  const handleContextLost = useCallback((e) => {
    e?.preventDefault?.();
    setHasWebGLError(true);
    setCanMountWebGL(false);
    setIsWebGLFrameReady(false);
    if (acquiredSlotRef.current) {
      acquiredSlotRef.current = false;
      activeWebGLCanvasCount = Math.max(0, activeWebGLCanvasCount - 1);
      notifySlotReleased();
    }
  }, []);

  const handleContextRestored = useCallback(() => {
    setHasWebGLError(false);
    if (interactive) {
      setIsWebGLFrameReady(false);
      setCanMountWebGL(true);
    }
  }, [interactive]);

  const handleWebGLError = useCallback(() => {
    setHasWebGLError(true);
    handleContextLost();
  }, [handleContextLost]);

  const acquireSlot = useCallback(() => {
    if (
      !acquiredSlotRef.current &&
      canUseWebGL &&
      (interactive || activeWebGLCanvasCount < MAX_CONCURRENT_WEBGL_CANVASES)
    ) {
      activeWebGLCanvasCount += 1;
      acquiredSlotRef.current = true;
      setCanMountWebGL(true);
      return true;
    }
    return false;
  }, [canUseWebGL, interactive]);

  const releaseSlot = useCallback(() => {
    if (acquiredSlotRef.current) {
      acquiredSlotRef.current = false;
      activeWebGLCanvasCount = Math.max(0, activeWebGLCanvasCount - 1);
      setCanMountWebGL(false);
      setIsWebGLFrameReady(false);
      notifySlotReleased();
    }
  }, []);

  const handleFrameReady = useCallback(() => {
    setIsWebGLFrameReady(true);
  }, []);

  // Slot Management Lifecycle — interactive canvases stay mounted across live measurement
  // edits so morph targets update instantaneously without tearing down the WebGL context.
  useEffect(() => {
    if (!interactive) return undefined;
    acquireSlot();
    return () => {
      releaseSlot();
    };
  }, [canUseWebGL, interactive, acquireSlot, releaseSlot]);

  useEffect(() => {
    if (interactive) return undefined;
    let isMounted = true;
    const needsWebGL = !getCachedSnapshot(avatarSignature, isMale);

    const handleSlotAttempt = () => {
      if (!isMounted) return;
      if (!getCachedSnapshot(avatarSignature, isMale)) {
        acquireSlot();
      }
    };

    if (needsWebGL) {
      const got = acquireSlot();
      if (!got) {
        slotReleaseSubscribers.add(handleSlotAttempt);
      }
    }

    return () => {
      isMounted = false;
      slotReleaseSubscribers.delete(handleSlotAttempt);
      releaseSlot();
    };
  }, [canUseWebGL, interactive, avatarSignature, isMale, acquireSlot, releaseSlot]);

  // Snapshot updates & subscription
  useEffect(() => {
    const cached = getCachedSnapshot(avatarSignature, isMale);
    if (cached) {
      setSnapshotUrl(cached);
      if (!interactive) {
        releaseSlot();
      }
    } else {
      setSnapshotUrl(null);
      if (canUseWebGL && !interactive) {
        acquireSlot();
      }
    }

    const handleSnapshot = (sig, dataUrl) => {
      if (sig === avatarSignature) {
        setSnapshotUrl(dataUrl);
        if (!interactive) {
          releaseSlot();
        }
      }
    };
    snapshotSubscribers.add(handleSnapshot);

    return () => {
      snapshotSubscribers.delete(handleSnapshot);
    };
  }, [avatarSignature, isMale, interactive, canUseWebGL, acquireSlot, releaseSlot]);

  // Handle external redraw triggers (e.g. closing 3D Dressing Room modal, returning from background)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleRedraw = () => {
      const cached = getCachedSnapshot(avatarSignature, isMale);
      if (cached) {
        setSnapshotUrl(cached);
      }
      if (!interactive) {
        if (acquiredSlotRef.current) {
          releaseSlot();
        }
      }
    };

    window.addEventListener('dressapp:redraw2d', handleRedraw);
    window.addEventListener('visibilitychange', handleRedraw);
    window.addEventListener('focus', handleRedraw);
    return () => {
      window.removeEventListener('dressapp:redraw2d', handleRedraw);
      window.removeEventListener('visibilitychange', handleRedraw);
      window.removeEventListener('focus', handleRedraw);
    };
  }, [avatarSignature, isMale, interactive, releaseSlot]);

  const canonicalFallbackUrl = isMale ? CANONICAL_MALE_SNAPSHOT_URL : CANONICAL_FEMALE_SNAPSHOT_URL;
  const shouldShowCanonicalFallback = !snapshotUrl && (!canUseWebGL || hasWebGLError);
  const activeSnapshotSrc = snapshotUrl || (shouldShowCanonicalFallback ? canonicalFallbackUrl : null);
  const hideStaticImgBecauseWebGLReady = interactive && canUseWebGL && canMountWebGL && isWebGLFrameReady;

  return (
    <div
      className={`relative flex items-center justify-center mx-auto select-none overflow-hidden ${className ? `${className} aspect-[200/450]` : 'h-full w-auto aspect-[200/450] max-h-full max-w-full'}`}
      data-testid="dynamic-3d-avatar"
      data-gender={isMale ? 'male' : 'female'}
      data-skin-color={activeSkinColor}
      data-hair-color={hairProps.color}
      data-interactive={interactive ? 'true' : 'false'}
    >
      {/* Initial load indicator before 3D model or cached custom snapshot is ready */}
      {!activeSnapshotSrc && !isWebGLFrameReady && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-[1] gap-2">
          <div className="w-8 h-8 rounded-full border-2 border-primary-brand/30 border-t-primary-brand animate-spin" />
        </div>
      )}

      {/* 3D Realistic Human Avatar Canvas (mounts when interactive or generating snapshot) */}
      {canUseWebGL && canMountWebGL && (
        <div
          className={`absolute inset-0 w-full h-full z-[2] ${
            interactive
              ? 'pointer-events-auto cursor-grab active:cursor-grabbing touch-none'
              : 'pointer-events-none'
          }`}
          onPointerDown={handleAvatarPointerDown}
          onPointerMove={handleAvatarPointerMove}
          onPointerUp={handleAvatarPointerUp}
          onPointerCancel={handleAvatarPointerUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          data-testid="interactive-avatar-touch-zone"
        >
          <Canvas
            orthographic
            frameloop={isStudioOverlayOpen ? 'demand' : 'always'}
            dpr={canvasDpr}
            camera={canvasCameraProps}
            gl={canvasGlProps}
            onCreated={({ gl, camera: createdCam }) => {
              if (createdCam?.isOrthographicCamera) {
                createdCam.left = -100;
                createdCam.right = 100;
                createdCam.top = 225;
                createdCam.bottom = -225;
                if (typeof createdCam.updateProjectionMatrix === 'function') {
                  createdCam.updateProjectionMatrix();
                }
              }
              const canvas = gl?.domElement;
              if (canvas) {
                canvas.addEventListener('webglcontextlost', handleContextLost, false);
                canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
              }
            }}
          >
            <ResponsiveOrthoCamera />
            <ambientLight intensity={1.15} />
            <hemisphereLight args={['#ffffff', '#cbd5e1', 0.85]} />
            <directionalLight position={[120, 180, 260]} intensity={1.35} />
            <directionalLight position={[-120, 80, 180]} intensity={0.55} />
            <directionalLight position={[0, 140, -200]} intensity={0.35} />
            <Avatar3DErrorBoundary onError={handleWebGLError}>
              <Suspense fallback={null}>
                <Realistic3DAvatarMesh
                  isMale={isMale}
                  skinColor={activeSkinColor}
                  hairProps={hairProps}
                  morphInfluences={morphInfluences}
                  height={height}
                  signature={avatarSignature}
                  interactive={interactive}
                  rotationRef={avatarRotationRef}
                  onFrameReady={handleFrameReady}
                />
              </Suspense>
            </Avatar3DErrorBoundary>
          </Canvas>
        </div>
      )}

      {/* Floating Reset Rotation Button when interactive and rotated */}
      {interactive && isAvatarRotated && (
        <button
          type="button"
          onClick={handleResetRotation}
          className="absolute bottom-2.5 start-2.5 z-30 p-1.5 rounded-full bg-white/90 dark:bg-slate-800/90 shadow border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 transition-all cursor-pointer"
          title={t('components.dynamicAvatar.resetRotation', { defaultValue: 'Reset rotation' })}
          aria-label={t('components.dynamicAvatar.resetAvatarRotation', { defaultValue: 'Reset avatar rotation' })}
          data-testid="reset-avatar-rotation-btn"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}

      {/* 
        Single Static 3D Avatar Snapshot:
        - Shows only the user's cached custom snapshot while WebGL boots (never the generic curly-black-hair canonical image),
          falling back to the canonical static image ONLY when WebGL is unavailable or failed.
        - Once live 3D WebGL has rendered its first frame (isWebGLFrameReady), this static image is cleanly hidden (sr-only opacity-0)
          so there is never a ghost or duplicate avatar behind the live 3D model.
      */}
      {activeSnapshotSrc && (
        <img
          src={activeSnapshotSrc}
          alt={isMale ? '3D Male Avatar' : '3D Female Avatar'}
          aria-hidden="true"
          className={
            hideStaticImgBecauseWebGLReady
              ? 'sr-only opacity-0 pointer-events-none'
              : 'absolute inset-0 w-full h-full object-contain pointer-events-none z-[1]'
          }
          onError={() => {
            if (activeSnapshotSrc !== canonicalFallbackUrl) {
              try {
                window.sessionStorage?.removeItem(SNAPSHOT_STORAGE_PREFIX + avatarSignature);
                window.localStorage?.removeItem(SNAPSHOT_STORAGE_PREFIX + avatarSignature);
              } catch {}
              rendered3DAvatarSnapshotCache.delete(avatarSignature);
              setSnapshotUrl(null);
            }
          }}
        />
      )}

      {/* Loading spinner while 3D mesh is preparing in interactive mode */}
      {interactive && canUseWebGL && canMountWebGL && !isWebGLFrameReady && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-[3] gap-2 bg-black/5 dark:bg-white/5">
          <div className="w-8 h-8 rounded-full border-2 border-primary-brand/30 border-t-primary-brand animate-spin" />
        </div>
      )}

      {/* 200x450 Coordinate Frame */}
      <svg
        viewBox="0 0 200 450"
        className="w-full h-full pointer-events-none z-[1] block select-none"
        style={{ maxHeight: '100%' }}
        aria-hidden="true"
      >
        <rect width="200" height="450" fill="none" opacity="0" />
        {showGuideLines && (
          <g className="text-slate-400/35 dark:text-slate-500/35 stroke-current stroke-[0.75] stroke-dasharray-[2,3]">
            <line x1="15" y1={anatomy.yShoulders} x2="185" y2={anatomy.yShoulders} />
            <line x1="20" y1={anatomy.yChest} x2="180" y2={anatomy.yChest} />
            <line x1="25" y1={anatomy.yWaist} x2="175" y2={anatomy.yWaist} />
            <line x1="20" y1={anatomy.yHip} x2="180" y2={anatomy.yHip} />
            <line x1="30" y1={anatomy.yCrotch} x2="170" y2={anatomy.yCrotch} />
          </g>
        )}
      </svg>

      {/* Garment / Overlay Children Slot */}
      {children}
    </div>
  );
}

useGLTF.preload(MALE_GLB_URL);
useGLTF.preload(FEMALE_GLB_URL);
