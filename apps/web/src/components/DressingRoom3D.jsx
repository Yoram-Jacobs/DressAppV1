import React, { Suspense, useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { OrbitControls, ContactShadows } from '@react-three/drei';
import * as THREE from 'three';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { userStore, closet as closetApi } from '@/lib/api';
import { isMaleGender } from '@/lib/gender';
import {
  X,
  RotateCw,
  Sparkles,
  Eye,
  EyeOff,
  User,
  Shirt,
  Footprints,
  Maximize2,
  Minimize2,
  RefreshCw,
  Layers,
  ChevronRight,
  ChevronLeft,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import AvatarMesh3D from './AvatarMesh3D';
import { getAvatarMetricTransform } from '@/lib/avatarAnatomyMath';
import ErrorBoundary from '@/components/ErrorBoundary';
import { useGLTF } from '@react-three/drei';
import GarmentMesh3D, { useShoePhotoLayout } from './GarmentMesh3D';
import {
  LAYER_COLLISION_OFFSETS,
  classifyGroupMemberRole,
  detectGarmentArchetypeSubtype,
  normalizeGarmentRole,
  resolveGarmentRenderOrder,
  resolveGarmentMetadataText,
  resolveGarmentSlot,
  isHoodedGarment,
  isSleevelessVestText,
} from '@/lib/garmentClassifier';
import {
  deriveGroupSetName,
  isMultiPieceGroup,
  collectGroupItemsForGarment,
} from '@dressapp/api-client';
import { preloadGarmentTextures } from '@/lib/garmentTextureLoader';
import { computeMorphInfluences, resolveHairProperties } from './DynamicAvatar';
import { resolveEffectiveGarmentUrl, resolveMediaUrl } from '@/lib/itemImage';
import { closetStore } from '@/lib/closetStore';
import { resolveNormalizedFootwearSpec, computeFootPose } from '@/lib/footwearFitting';
import { useOutfitEvaluation } from '@/lib/outfitAesthetics';
import OutfitAestheticNotice from '@/components/stylist/OutfitAestheticNotice';
import { resolveGloveSpec } from '@/lib/gloveBuilder3D';
import { RE_HAT_BANDANA, RE_HAT_HEADBAND, RE_SKIRT_TERMS, resolveGarmentLength } from '@/lib/garmentBuilder3D';
import { resolveBottomLength } from '@/lib/garmentSilhouette';
import { hasUnicodeTerm } from '@/lib/unicodeMatch';
import { isNonCollaredTopText, isCollaredShirtText } from '@/lib/necklineClassifier';
import { isHijabGarment } from '@/lib/hijabTextureSynthesizer';
import { labelForRole } from '@/lib/taxonomy';
import { useModalBack } from '@/lib/useModalBack';

function isGarmentItemHooded(garment) {
  if (!garment) return false;
  const metaText = resolveGarmentMetadataText(garment) || garment.name || garment.title || '';
  return isHoodedGarment({
    rawSlot: resolveGarmentSlot(garment, garment.slot),
    slot: garment.slot,
    category: garment.category || garment.rawItem?.category,
    garmentText: metaText,
  });
}

function classifyBandanaHeadwearStyle(garment) {
  if (!garment || garment.slot !== 'headwear') return null;
  if (isHijabGarment(garment)) return null;
  const idTxt = [
    garment.title,
    garment.name,
    garment.sub_category,
    garment.item_type,
    garment.rawItem?.title,
    garment.rawItem?.name,
    garment.rawItem?.sub_category,
    garment.rawItem?.item_type,
  ]
    .filter(Boolean)
    .join(' ');
  const fullTxt = resolveGarmentMetadataText(garment) || idTxt;
  if (hasUnicodeTerm(idTxt, RE_HAT_HEADBAND)) return 'folded';
  if (hasUnicodeTerm(idTxt, RE_HAT_BANDANA)) return 'full';
  if (fullTxt && fullTxt !== idTxt) {
    if (hasUnicodeTerm(fullTxt, RE_HAT_HEADBAND)) return 'folded';
    if (hasUnicodeTerm(fullTxt, RE_HAT_BANDANA)) return 'full';
  }
  return null;
}

function isGarmentItemCollared(garment) {
  if (!garment) return false;
  const rawSlot = resolveGarmentSlot(garment, garment.slot);
  if (rawSlot !== 'top') return false;
  const metaText = resolveGarmentMetadataText(garment) || garment.name || garment.title || '';
  if (
    /\b(?:kurta|kurti|robe|kaftan|sherwani)\b|קורטה|כורטה|שרוואני/i.test(metaText) ||
    isNonCollaredTopText(metaText)
  ) {
    return false;
  }
  const neckRaw = String(garment.neckline || garment.neckline_style || garment.rawItem?.neckline || '').toLowerCase();
  if (['crew_neck', 'v_neck', 'scoop', 'square', 'halter', 'strapless', 'sweetheart', 'boat_neck', 'high_neck'].includes(neckRaw)) {
    return false;
  }
  return neckRaw === 'collared' || isCollaredShirtText(metaText);
}

function isGarmentItemNecktie(garment) {
  if (!garment) return false;
  const rawSlot = resolveGarmentSlot(garment, garment.slot);
  if (rawSlot !== 'necktie') return false;
  const metaText = resolveGarmentMetadataText(garment) || garment.name || garment.title || '';
  const subtype = detectGarmentArchetypeSubtype({ garmentText: metaText, rawSlot, garment });
  if (['scarf', 'shawl', 'necklace', 'choker', 'earrings', 'bracelet', 'ring'].includes(subtype)) {
    return false;
  }
  return !/(?:scarf|shawl|wrap|stole|pashmina|צעיף|שאל|מטפחת)/i.test(metaText);
}

class SafeGarmentWrapper extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err) {
    console.warn(`[3D Dressing Room] Error rendering garment in slot ${this.props.slot}:`, err);
  }
  componentDidUpdate(prevProps) {
    if (
      this.state.hasError &&
      (prevProps.garmentId !== this.props.garmentId ||
        prevProps.slot !== this.props.slot ||
        prevProps.resetKey !== this.props.resetKey)
    ) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) return this.props.fallback || null;
    return this.props.children;
  }
}

class SafeShadowWrapper extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err) {
    console.warn('[3D Dressing Room] ContactShadows error caught gracefully:', err);
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

class SafeAvatarWrapper extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, retryCount: 0 };
    this._retryTimer = null;
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(err) {
    console.warn('[3D Dressing Room] AvatarMesh3D load/render error (auto-retrying):', err);
    if (this.state.retryCount < 2 && !this._retryTimer) {
      this._retryTimer = setTimeout(() => {
        this._retryTimer = null;
        this.setState((prev) => ({ hasError: false, retryCount: prev.retryCount + 1 }));
      }, 450);
    }
  }
  componentDidUpdate(prevProps) {
    if (this.state.hasError && (prevProps.isMale !== this.props.isMale || prevProps.resetKey !== this.props.resetKey)) {
      this.setState({ hasError: false, retryCount: 0 });
    }
  }
  componentWillUnmount() {
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

// ─── Static Spotlight Shadow Map Controller (avoids re-rendering shadow map on pure camera orbit) ───
function StaticShadowMapController({ shadowKey }) {
  const { gl } = useThree();
  const pendingUpdatesRef = useRef(2);

  useEffect(() => {
    if (!gl?.shadowMap) return undefined;
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    pendingUpdatesRef.current = 2;
    return () => {
      if (gl?.shadowMap) {
        gl.shadowMap.autoUpdate = true;
      }
    };
  }, [gl, shadowKey]);

  useFrame(() => {
    if (!gl?.shadowMap) return;
    if (pendingUpdatesRef.current > 0) {
      gl.shadowMap.needsUpdate = true;
      pendingUpdatesRef.current -= 1;
    }
  });

  return null;
}

// ─── Creamy Boutique Studio Pedestal & Room ───
function StudioPedestal({ shadowBakeKey = 'init', ready = true }) {
  return (
    <group position={[0, 0, 0]}>
      {/* Soft warm contact shadow baked once per outfit/avatar change (not every orbit frame) */}
      <SafeShadowWrapper>
        <ContactShadows
          key={shadowBakeKey}
          frames={ready ? 2 : 1}
          opacity={0.42}
          scale={2.6}
          blur={1.8}
          far={1.4}
          resolution={256}
          color="#3A3226"
          position={[0, 0.001, 0]}
        />
      </SafeShadowWrapper>

      {/* Main Alabaster / Warm Ivory Dais */}
      <mesh position={[0, -0.026, 0]} receiveShadow>
        <cylinderGeometry args={[0.84, 0.88, 0.05, 64]} />
        <meshStandardMaterial
          color="#F5F2EB"
          roughness={0.40}
          metalness={0.06}
        />
      </mesh>

      {/* Polished Champagne Gold Rim Ring */}
      <mesh position={[0, 0.0005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.815, 0.842, 64]} />
        <meshStandardMaterial
          color="#C5A880"
          roughness={0.22}
          metalness={0.78}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>

      {/* Gentle studio cyclorama floor plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.027, 0]} receiveShadow>
        <planeGeometry args={[14, 14]} />
        <meshStandardMaterial color="#FAF7F2" roughness={0.88} />
      </mesh>

      {/* Subtle warm rear cyclorama studio wall (no shadow receiving — avoids PCF sampling across background wall) */}
      <mesh position={[0, 2.5, -2.5]}>
        <planeGeometry args={[14, 8]} />
        <meshStandardMaterial color="#FAF8F5" roughness={0.95} />
      </mesh>
    </group>
  );
}

// ─── Camera Controller & Animated Transitions ───
export const GARMENT_CAMERA_TARGETS = {
  shoes: { target: [0, 0.12, 0], pos: [0, 0.32, 0.95] },
  bottom: { target: [0, 0.60, 0], pos: [0, 0.70, 1.95] },
  top: { target: [0, 1.16, 0], pos: [0, 1.20, 1.65] },
  outerwear: { target: [0, 1.00, 0], pos: [0, 1.05, 2.05] },
  dress: { target: [0, 0.98, 0], pos: [0, 1.02, 2.10] },
  necktie: { target: [0, 1.25, 0], pos: [0, 1.28, 1.15] },
  belt: { target: [0, 1.05, 0], pos: [0, 1.08, 1.15] },
  watch: { target: [0.39, 1.00, 0.02], pos: [0.48, 1.06, 0.62] },
  headwear: { target: [0, 1.66, 0], pos: [0, 1.70, 0.95] },
  hijab: { target: [0, 1.435, 0], pos: [0, 1.485, 1.24] },
  glasses: { target: [0, 1.62, 0], pos: [0, 1.64, 0.85] },
  gloves: { target: [0, 0.89, 0.02], pos: [0, 0.93, 0.68] },
  bag: { target: [-0.24, 0.82, 0.04], pos: [-0.30, 0.88, 1.20] },
  jumpsuit: { target: [0, 0.88, 0], pos: [0, 0.96, 2.35] },
  cape: { target: [0, 1.05, 0], pos: [0, 1.12, 2.15] },
  swimsuit: { target: [0, 1.05, 0], pos: [0, 1.10, 1.85] },
  socks: { target: [0, 0.16, 0], pos: [0, 0.24, 0.95] },
  bowtie: { target: [0, 1.38, 0], pos: [0, 1.40, 0.78] },
  scarf: { target: [0, 1.34, 0], pos: [0, 1.36, 1.00] },
  necklace: { target: [0, 1.34, 0], pos: [0, 1.36, 0.82] },
  choker: { target: [0, 1.42, 0], pos: [0, 1.44, 0.72] },
  earrings: { target: [0, 1.56, 0], pos: [0, 1.58, 0.68] },
  bracelet: { target: [0.39, 0.99, 0.02], pos: [0.48, 1.04, 0.58] },
  ring: { target: [0.40, 0.89, 0.02], pos: [0.48, 0.94, 0.50] },
  accessory: { target: [0, 1.15, 0], pos: [0, 1.20, 1.25] },
  full: { target: [0, 0.85, 0], pos: [0, 0.96, 2.82] },
};

function CameraController({
  cameraPreset,
  setCameraPreset,
  controlsRef,
  activeGarmentSlot,
  showAvatar,
  initialTarget,
  autoRotate,
  onUserInteraction,
}) {
  const { camera } = useThree();
  const targetCamPos = useRef(new THREE.Vector3(0, 1.05, 2.5));
  const targetLookAt = useRef(new THREE.Vector3(...(initialTarget || [0, 0.95, 0])));
  const frameCount = useRef(0);
  const smoothDeltaRef = useRef(1 / 60);

  // Initialize controls target once on mount
  useEffect(() => {
    if (controlsRef?.current && initialTarget) {
      controlsRef.current.target.set(...initialTarget);
      controlsRef.current.update();
    }
  }, [controlsRef, initialTarget]);

  // When user interacts with OrbitControls (starts dragging / rotating / pinching),
  // instantly release programmatic animation so drag-to-rotate is completely uninhibited.
  useEffect(() => {
    const controls = controlsRef?.current;
    if (!controls) return;
    const handleUserStart = () => {
      setCameraPreset(null);
      onUserInteraction?.();
    };
    controls.addEventListener('start', handleUserStart);
    return () => {
      controls.removeEventListener('start', handleUserStart);
    };
  }, [controlsRef, setCameraPreset, onUserInteraction]);

  useEffect(() => {
    if (!cameraPreset) return;
    frameCount.current = 0;

    const currentTarget = controlsRef?.current ? controlsRef.current.target : targetLookAt.current;

    if (cameraPreset === 'full') {
      targetCamPos.current.set(...GARMENT_CAMERA_TARGETS.full.pos);
      targetLookAt.current.set(...GARMENT_CAMERA_TARGETS.full.target);
    } else if (cameraPreset === 'upper' || cameraPreset === 'torso') {
      targetCamPos.current.set(0, 1.3, 1.2);
      targetLookAt.current.set(0, 1.25, 0);
    } else if (cameraPreset === 'lower' || cameraPreset === 'footwear') {
      targetCamPos.current.set(0, 0.2, 0.9);
      targetLookAt.current.set(0, 0.15, 0);
    } else if (cameraPreset === 'garment' || cameraPreset === 'item') {
      const slotConfig = GARMENT_CAMERA_TARGETS[activeGarmentSlot] || GARMENT_CAMERA_TARGETS.full;
      targetCamPos.current.set(...slotConfig.pos);
      targetLookAt.current.set(...slotConfig.target);
    } else if (cameraPreset === 'back' || cameraPreset === 'side') {
      // Orbit around the current target or the model center
      const cy = currentTarget.y || 0.85;
      const base = (!showAvatar && GARMENT_CAMERA_TARGETS[activeGarmentSlot])
        ? GARMENT_CAMERA_TARGETS[activeGarmentSlot]
        : { target: [0, cy, 0], pos: [0, camera.position.y || 0.96, 2.82] };
      const px = camera.position.x || base.pos[0];
      const py = camera.position.y || base.pos[1];
      const pz = camera.position.z || base.pos[2];
      const tx = currentTarget.x ?? base.target[0];
      const ty = cy;
      const tz = currentTarget.z ?? base.target[2];
      const dist = Math.max(1.2, Math.hypot(px - tx, pz - tz) || 2.82);
      if (cameraPreset === 'back') {
        targetCamPos.current.set(tx, py, tz - dist);
      } else {
        targetCamPos.current.set(tx + dist, py, tz);
      }
      targetLookAt.current.set(tx, ty, tz);
    } else if (cameraPreset === 'reset') {
      if (!showAvatar && activeGarmentSlot) {
        const slotConfig = GARMENT_CAMERA_TARGETS[activeGarmentSlot] || GARMENT_CAMERA_TARGETS.full;
        targetCamPos.current.set(...slotConfig.pos);
        targetLookAt.current.set(...slotConfig.target);
      } else {
        targetCamPos.current.set(...GARMENT_CAMERA_TARGETS.full.pos);
        targetLookAt.current.set(...GARMENT_CAMERA_TARGETS.full.target);
      }
    }
  }, [cameraPreset, activeGarmentSlot, showAvatar, controlsRef, camera]);

  useFrame((_, delta) => {
    // Safety check: if camera position exploded to NaN or infinity (e.g. from background tab resume)
    if (
      !Number.isFinite(camera.position.x) ||
      !Number.isFinite(camera.position.y) ||
      !Number.isFinite(camera.position.z)
    ) {
      camera.position.set(0, 1.05, 2.5);
      if (controlsRef?.current) {
        controlsRef.current.target.set(0, 0.95, 0);
        controlsRef.current.update();
      }
      return;
    }
    if (!cameraPreset) {
      if (autoRotate && controlsRef?.current) {
        // Clamp spikes to 0.05s and EMA-smooth delta so minor frame jitter never causes jerky jumps.
        const rawDelta = Math.min(Math.max(0, delta), 0.05);
        smoothDeltaRef.current = smoothDeltaRef.current * 0.78 + rawDelta * 0.22;
        const stepDelta = smoothDeltaRef.current;
        // Constant angular velocity matching OrbitControls autoRotateSpeed=10.0 at 60 FPS
        // (6.0s per full 360° orbit), smoothly paced across frame-rate fluctuations.
        const AUTO_ROTATE_RAD_PER_SEC = (2 * Math.PI) / 6;
        const t = controlsRef.current.target;
        const dx = camera.position.x - t.x;
        const dz = camera.position.z - t.z;
        const radius = Math.hypot(dx, dz);
        if (radius > 1e-4 && Number.isFinite(radius)) {
          const nextAngle = Math.atan2(dx, dz) - AUTO_ROTATE_RAD_PER_SEC * stepDelta;
          camera.position.x = t.x + Math.sin(nextAngle) * radius;
          camera.position.z = t.z + Math.cos(nextAngle) * radius;
          // OrbitControls runs its own damping update every frame; avoid calling controls.update() twice.
          camera.lookAt(t);
        }
      } else {
        smoothDeltaRef.current = 1 / 60;
      }
      return;
    }
    frameCount.current += 1;
    // Clamp delta so resumption from inactive background tab (delta > 1s) does not cause math divergence
    const safeDelta = Math.min(Math.max(0, delta), 0.1);
    const lerpSpeed = Math.min(1, safeDelta * 6);
    // Orbit around the look-at point (azimuth + radius + height) instead of cutting
    // straight through the model when moving between front / side / back views.
    const look = targetLookAt.current;
    const cx = camera.position.x - look.x;
    const cz = camera.position.z - look.z;
    const dxT = targetCamPos.current.x - look.x;
    const dzT = targetCamPos.current.z - look.z;
    const a0 = Math.atan2(cx, cz);
    const a1 = Math.atan2(dxT, dzT);
    let da = a1 - a0;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const r0 = Math.hypot(cx, cz);
    const r1 = Math.hypot(dxT, dzT);
    const a = a0 + da * lerpSpeed;
    const r = r0 + (r1 - r0) * lerpSpeed;
    const nextX = look.x + Math.sin(a) * r;
    const nextY = camera.position.y + (targetCamPos.current.y - camera.position.y) * lerpSpeed;
    const nextZ = look.z + Math.cos(a) * r;

    if (Number.isFinite(nextX) && Number.isFinite(nextY) && Number.isFinite(nextZ)) {
      camera.position.set(nextX, nextY, nextZ);
    }

    if (controlsRef?.current && Number.isFinite(look.x) && Number.isFinite(look.y) && Number.isFinite(look.z)) {
      controlsRef.current.target.lerp(targetLookAt.current, lerpSpeed);
      controlsRef.current.update();
    }

    const distToTarget = camera.position.distanceTo(targetCamPos.current);
    if (distToTarget < 0.05 || frameCount.current > 45) {
      if (distToTarget < 0.12) {
        camera.position.copy(targetCamPos.current);
      }
      if (controlsRef?.current) {
        controlsRef.current.target.copy(targetLookAt.current);
        controlsRef.current.update();
      }
      setCameraPreset(null);
    }
  });

  return null;
}

const EMPTY_OBJ = Object.freeze({});

/**
 * DressingRoom3D
 * 
 * Interactive 3D Try-On Studio where the user's customized avatar wears their outfit pieces
 * with 360° orbit rotation, creamy white boutique studio walls, contact shadows,
 * clickable garment rack cards, and individual layer toggling.
 */
export default function DressingRoom3D({
  open,
  isOpen,
  onOpenChange,
  onClose,
  outfit = null,
  outfitItems,
  garments,
  profile = null,
  measurements: propMeasurements,
  sex: propSex,
  skinColor: propSkinColor,
  hair: propHair,
  shapeParams: propShapeParams,
  initialShowAvatar,
  showAvatar: controlledShowAvatar,
  onToggleAvatar,
  focusedSlot,
  standaloneMode = false,
  embedded = false,
  onItemClick,
  weather = null,
  occasion = 'daily',
  location = null,
  closetItems = null,
  onReplaceItem = null,
  bandanaStyle: controlledBandanaStyle = null,
  onBandanaStyleChange = null,
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const isDialogOpen = open !== undefined ? Boolean(open) : Boolean(isOpen);
  const handleOpenChange = useCallback(
    (val) => {
      onOpenChange?.(val);
      if (!val) {
        onClose?.();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('dressapp:redraw2d'));
        }
      }
    },
    [onOpenChange, onClose]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !isDialogOpen) return undefined;
    window.dispatchEvent(new CustomEvent('dressapp:3d-studio-state', { detail: { open: true } }));
    return () => {
      window.dispatchEvent(new CustomEvent('dressapp:3d-studio-state', { detail: { open: false } }));
    };
  }, [isDialogOpen]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('dressapp:redraw2d'));
      }
    };
  }, []);

  // Hook mobile back button / hardware Back navigation to close the 3D modal cleanly
  useModalBack(!embedded && isDialogOpen, () => handleOpenChange(false));

  const [canvasKey, setCanvasKey] = useState(0);
  const [isContextLost, setIsContextLost] = useState(false);
  const glRef = useRef(null);
  const contextCleanupRef = useRef(null);
  const remountTimerRef = useRef(null);

  const scheduleCanvasRemount = useCallback((delayMs = 100) => {
    if (remountTimerRef.current) return;
    remountTimerRef.current = setTimeout(() => {
      remountTimerRef.current = null;
      setIsContextLost(false);
      setCanvasKey((k) => k + 1);
    }, delayMs);
  }, []);

  useEffect(() => {
    return () => {
      if (remountTimerRef.current) {
        clearTimeout(remountTimerRef.current);
        remountTimerRef.current = null;
      }
      contextCleanupRef.current?.();
      contextCleanupRef.current = null;
    };
  }, []);

  const handleCanvasCreated = useCallback(({ gl }) => {
    contextCleanupRef.current?.();
    contextCleanupRef.current = null;
    glRef.current = gl;
    if (gl) {
      gl.toneMapping = THREE.NeutralToneMapping;
      gl.toneMappingExposure = 1.08;
    }
    setIsContextLost(false);
    const canvas = gl?.domElement;
    if (!canvas) return;

    const onLost = (e) => {
      // Calling preventDefault tells the browser that our application can recover from context loss.
      // Without preventDefault(), the browser will permanently dispose of the WebGL context!
      e.preventDefault();
      console.warn('[DressingRoom3D] WebGL context lost (tab backgrounded/reclaimed). Awaiting restoration...');
      setIsContextLost(true);
    };

    const onRestored = () => {
      console.info('[DressingRoom3D] WebGL context restored. Rebuilding 3D studio pipeline...');
      scheduleCanvasRemount(80);
    };

    canvas.addEventListener('webglcontextlost', onLost, false);
    canvas.addEventListener('webglcontextrestored', onRestored, false);
    contextCleanupRef.current = () => {
      canvas.removeEventListener('webglcontextlost', onLost, false);
      canvas.removeEventListener('webglcontextrestored', onRestored, false);
    };
  }, [scheduleCanvasRemount]);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isDialogOpen) {
        // Tab became visible again. Check if WebGL context was lost or needs remount
        const gl = glRef.current;
        const isLost = gl?.isContextLost ? gl.isContextLost() : gl?.getContext?.()?.isContextLost?.();
        if (isLost || isContextLost) {
          console.warn('[DressingRoom3D] Tab resumed with lost WebGL context; remounting Canvas...');
          scheduleCanvasRemount(100);
        } else if (controlsRef?.current) {
          try {
            controlsRef.current.update();
          } catch {}
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
    };
  }, [isDialogOpen, isContextLost, scheduleCanvasRemount]);

  const { user } = useAuth?.() || {};
  const storedUser = user || userStore?.get?.() || EMPTY_OBJ;
  const effectiveProfile = profile || storedUser?.profile || storedUser || EMPTY_OBJ;

  const activeItems = garments || outfitItems || EMPTY_OBJ;
  const activeMeasurements = propMeasurements || effectiveProfile?.measurements || effectiveProfile?.body_measurements || storedUser?.body_measurements || storedUser?.measurements || EMPTY_OBJ;
  const activeSex = propSex || effectiveProfile?.gender || effectiveProfile?.sex || effectiveProfile?.gender_identity || storedUser?.gender || storedUser?.sex || activeMeasurements?.gender || 'female';
  const activeSkinColor = propSkinColor || effectiveProfile?.skin_tone || effectiveProfile?.skinColor || storedUser?.skin_tone || '#E0AC69';
  const activeHair = propHair || effectiveProfile?.hair || storedUser?.hair || EMPTY_OBJ;
  const activeShapeParams = propShapeParams || effectiveProfile?.shape_params || effectiveProfile?.shapeParams || storedUser?.avatar_shape_params || EMPTY_OBJ;

  const isMale = isMaleGender(activeSex || activeMeasurements?.gender);

  const [autoRotate, setAutoRotate] = useState(false);
  const [cameraPreset, setCameraPreset] = useState(null);
  const [hoodMode, setHoodMode] = useState('off'); // 'off' (draped back) | 'on' (up over head)
  const [internalBandanaStyle, setInternalBandanaStyle] = useState(null); // null = auto | 'folded' | 'full'
  const [collarModeOverride, setCollarModeOverride] = useState(null); // null = auto ('buttoned' with tie, else 'open') | 'open' | 'buttoned'
  const [layerVisibility, setLayerVisibility] = useState({});
  const [showConflictHighlight, setShowConflictHighlight] = useState(true);
  const [showRack, setShowRack] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? false : true));
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [internalShowAvatar, setInternalShowAvatar] = useState(
    initialShowAvatar !== undefined ? Boolean(initialShowAvatar) : (standaloneMode ? false : true)
  );
  const showAvatar = controlledShowAvatar !== undefined ? controlledShowAvatar : internalShowAvatar;

  const handleToggleAvatar = useCallback((e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setAutoRotate(false);
    const nextVal = !showAvatar;
    if (controlledShowAvatar === undefined) {
      setInternalShowAvatar(nextVal);
    }
    onToggleAvatar?.(nextVal);
    if (!nextVal) {
      setCameraPreset('garment');
    } else {
      setCameraPreset('full');
    }
  }, [showAvatar, controlledShowAvatar, onToggleAvatar]);

  const controlsRef = useRef(null);
  const containerRef = useRef(null);
  const [hydratedGroupMembers, setHydratedGroupMembers] = useState({});
  const hydratedFetchedRef = useRef(new Set());

  // Parents (e.g. ItemDetail) rebuild the items object on every render. Key the
  // normalized garments on a content signature so the 3D scene is not re-created
  // (and suspended Canvas mounts are not restarted) by unrelated re-renders.
  const itemsSignature = Object.entries(activeItems || {})
    .map(([k, v]) => (v && typeof v === 'object'
      ? [
          k,
          v.id,
          v.group_id,
          v.url,
          v.image_url,
          v.clean_image_url,
          v.category,
          v.sub_category,
          v.subcategory,
          v.item_type,
          v.title,
          v.name,
          v.caption,
          v.description,
          v.material,
          v.fabric,
          v.fit,
          v.cut,
          v.length,
          v.pattern,
          v.heel_height,
          v.sole_type,
          v.garment_anatomy ? JSON.stringify(v.garment_anatomy) : '',
          v.footwear_anatomy ? JSON.stringify(v.footwear_anatomy) : '',
          (v.view_urls || []).join(','),
          (v.group_members || []).map((m) => m?.id).join(','),
          (v.group_items || []).map((m) => m?.id || m?.url).join(','),
        ].join('~')
      : `${k}~${v}`))
    .join('|');
  const activeItemsRef = useRef(activeItems);
  activeItemsRef.current = activeItems;

  // Normalize active garment items from outfit / outfitItems / garments
  const activeGarments = useMemo(() => {
    const list = [];
    const entries = Object.entries(activeItemsRef.current || {});
    const allClosetItems = (closetStore?.getSnapshot?.()?.items || []).filter(Boolean);
    const expandedPieceIds = new Set();
    const explicitSlots = new Set();
    entries.forEach(([slotKey, item]) => {
      if (!item) return;
      const g = typeof item === 'object' ? item : { id: item, slot: slotKey };
      const eid = g.id || g._id || g.closet_item_id;
      if (eid) expandedPieceIds.add(eid);
      explicitSlots.add(resolveGarmentSlot(g, slotKey));
    });

    const buildNormalizedGarment = (obj, slotVal, extra = {}) => {
      const objId = obj.id || obj._id || obj.closet_item_id;
      const match = objId
        ? allClosetItems.find((it) => (it.id || it._id) === objId)
        : null;
      const rawUrl = resolveEffectiveGarmentUrl(obj) || obj.clean_image_url || obj.url || obj.image_url;
      let resolvedUrl = rawUrl ? (resolveMediaUrl(rawUrl) || rawUrl) : '';
      if (typeof resolvedUrl === 'string') {
        const m = resolvedUrl.match(/^\/assets\/onboarding\/([wm]_[a-z0-9_]+)\.png(\?.*)?$/i);
        if (m && !/_cutout$/i.test(m[1])) {
          resolvedUrl = `/assets/onboarding/${m[1]}_cutout.png${m[2] || ''}`;
        }
      }
      return {
        slot: slotVal,
        id: objId || slotVal,
        name: obj.name || obj.title || match?.name || match?.title || obj.caption || slotVal,
        url: resolvedUrl,
        category: obj.category || match?.category || slotVal,
        sub_category: obj.sub_category || obj.subcategory || match?.sub_category || '',
        subcategory: obj.subcategory || obj.sub_category || match?.subcategory || '',
        item_type: obj.item_type || obj.itemType || match?.item_type || '',
        itemType: obj.itemType || obj.item_type || match?.itemType || '',
        caption: obj.caption || obj.description || '',
        description: obj.description || obj.caption || '',
        material: obj.material || obj.fabric || '',
        fabric: obj.fabric || obj.material || '',
        fabric_materials: obj.fabric_materials || match?.fabric_materials || [],
        fit: obj.fit || match?.fit || obj.cut || '',
        cut: obj.cut || obj.fit || '',
        silhouette: obj.silhouette || match?.silhouette || '',
        sleeve_length: obj.sleeve_length || match?.sleeve_length || '',
        dress_code: obj.dress_code || match?.dress_code || '',
        title: obj.title || match?.title || obj.name || '',
        color: obj.color || match?.color || '',
        colors: obj.colors || match?.colors || null,
        length: obj.length || '',
        pattern: obj.pattern || match?.pattern || '',
        group_id: obj.group_id || match?.group_id || null,
        group_name: obj.group_name || match?.group_name || null,
        is_group_set: Boolean(obj.is_group_set || match?.is_group_set),
        displayRole: extra.displayRole || obj.displayRole || (obj.role === 'mid_layer' ? 'mid_layer' : slotVal),
        heel_height: obj.heel_height,
        sole_type: obj.sole_type,
        footwear_anatomy: obj.footwear_anatomy || obj.item?.footwear_anatomy || obj.closet_item?.footwear_anatomy || match?.footwear_anatomy || null,
        garment_anatomy: obj.garment_anatomy || obj.item?.garment_anatomy || obj.closet_item?.garment_anatomy || match?.garment_anatomy || null,
        group_items: Array.isArray(obj.group_items)
          ? obj.group_items
          : (Array.isArray(match?.group_items) ? match.group_items : []),
        extraViews: [],
        extraViewMeta: {},
        rawItem: obj,
        ...extra,
      };
    };

    entries.forEach(([slotKey, item]) => {
      if (!item) return;
      const g = typeof item === 'object' ? item : { id: item, slot: slotKey };
      if (!g.url && !g.image_url && !g.clean_image_url) return;
      const normSlot = resolveGarmentSlot(g, slotKey);
      const rawFrontUrl = resolveEffectiveGarmentUrl(g) || g.url || g.image_url;
      let frontUrl = rawFrontUrl;
      if (typeof frontUrl === 'string') {
        const onboardingAssetMatch = frontUrl.match(/^\/assets\/onboarding\/([wm]_[a-z0-9_]+)\.png(\?.*)?$/i);
        if (onboardingAssetMatch && !/_cutout$/i.test(onboardingAssetMatch[1])) {
          frontUrl = `/assets/onboarding/${onboardingAssetMatch[1]}_cutout.png${onboardingAssetMatch[2] || ''}`;
        }
      }

      // Item group: every other photo of the same garment (back / side / top views) removes the guesswork
      const extraViews = [];
      const extraViewMeta = {};
      const seenViews = new Set([frontUrl, rawFrontUrl].filter(Boolean));
      const extractHint = (u, fieldHint = '') => {
        if (!u || typeof u === 'string') return fieldHint;
        return [
          fieldHint,
          u.view_angle,
          u.angle,
          u.side,
          u.view,
          u.caption,
        ].filter(Boolean).join(' ').trim();
      };
      const pushView = (u, fieldHint = '') => {
        if (!u) return;
        const rawResolved = typeof u === 'string'
          ? u
          : (resolveEffectiveGarmentUrl(u) || u.clean_image_url || u.url || u.image_url);
        if (!rawResolved) return;
        const resolved = resolveMediaUrl(rawResolved) || rawResolved;
        const hint = extractHint(u, fieldHint);
        if (!seenViews.has(resolved)) {
          seenViews.add(resolved);
          extraViews.push(resolved);
          if (hint) extraViewMeta[resolved] = hint;
        } else if (hint && !extraViewMeta[resolved]) {
          extraViewMeta[resolved] = hint;
        }
      };
      (Array.isArray(g.view_urls) ? g.view_urls : []).forEach((u) => pushView(u));
      (Array.isArray(g.additional_images) ? g.additional_images : []).forEach((u) => pushView(u));
      (Array.isArray(g.images) ? g.images : []).forEach((u) => pushView(u));
      (Array.isArray(g.views) ? g.views : []).forEach((u) => pushView(u));
      (Array.isArray(g.pov_images) ? g.pov_images : []).forEach((u) => pushView(u));
      (Array.isArray(g.angles) ? g.angles : []).forEach((u) => pushView(u));
      if (g.back_image_url) pushView(g.back_image_url, 'back');
      if (g.back_view_url) pushView(g.back_view_url, 'back');
      if (g.rear_image_url) pushView(g.rear_image_url, 'back');
      if (g.side_image_url) pushView(g.side_image_url, 'side');
      if (g.side_view_url) pushView(g.side_view_url, 'side');
      if (g.profile_image_url) pushView(g.profile_image_url, 'side');
      if (g.top_image_url) pushView(g.top_image_url, 'top');
      const itemId = g.id || g._id || g.closet_item_id;
      const closetMatch = itemId
        ? allClosetItems.find((it) => (it.id || it._id) === itemId)
        : null;
      const effectiveGroupId = g.group_id || closetMatch?.group_id;
      const hydratedMembers = hydratedGroupMembers[itemId];
      const allGroupDocs = collectGroupItemsForGarment(
        {
          ...(closetMatch || {}),
          ...g,
          group_members: [
            ...(Array.isArray(g.group_members) ? g.group_members : []),
            ...(Array.isArray(closetMatch?.group_members) ? closetMatch.group_members : []),
            ...(Array.isArray(hydratedMembers) ? hydratedMembers : []),
          ],
        },
        allClosetItems
      );
      const isHostGroupSet = isMultiPieceGroup(allGroupDocs);
      const derivedSetName = isHostGroupSet
        ? (g.group_name || closetMatch?.group_name || deriveGroupSetName(allGroupDocs))
        : null;
      const setMeta = isHostGroupSet
        ? {
            group_id: effectiveGroupId || itemId || null,
            group_name: derivedSetName,
            is_group_set: true,
            group_piece_count: allGroupDocs.length,
          }
        : {};

      const handleGroupMember = (m) => {
        if (!m) return;
        const mId = typeof m === 'object' ? (m.id || m._id || m.closet_item_id) : null;
        if (mId && (mId === g.id || mId === itemId)) return;
        const memberRole = classifyGroupMemberRole(g, m, normSlot);
        if (memberRole.kind === 'set_piece') {
          if (mId && expandedPieceIds.has(mId)) return;
          const isMidLayerPiece = memberRole.slot === 'mid_layer';
          const renderSlot = isMidLayerPiece ? 'outerwear' : memberRole.slot;
          // Allow mid_layer pieces (e.g. formal vest inside a 3-piece suit) to layer under outerwear blazer/jacket
          // instead of being dropped because 'outerwear' or 'top' is already in explicitSlots.
          if (!isMidLayerPiece && explicitSlots.has(renderSlot)) return;
          const piece = buildNormalizedGarment(m, renderSlot, {
            ...setMeta,
            displayRole: isMidLayerPiece ? 'mid_layer' : renderSlot,
          });
          if (!piece.url) return;
          if (mId) expandedPieceIds.add(mId);
          if (!isMidLayerPiece) explicitSlots.add(renderSlot);
          list.push(piece);
        } else {
          pushView(m);
        }
      };

      (Array.isArray(g.group_members) ? g.group_members : []).forEach(handleGroupMember);
      (Array.isArray(g.group_items) ? g.group_items : []).forEach(handleGroupMember);

      if (closetMatch) {
        (Array.isArray(closetMatch.view_urls) ? closetMatch.view_urls : []).forEach((u) => pushView(u));
        (Array.isArray(closetMatch.additional_images) ? closetMatch.additional_images : []).forEach((u) => pushView(u));
        (Array.isArray(closetMatch.group_members) ? closetMatch.group_members : []).forEach(handleGroupMember);
        (Array.isArray(closetMatch.group_items) ? closetMatch.group_items : []).forEach(handleGroupMember);
        if (closetMatch.back_image_url) pushView(closetMatch.back_image_url, 'back');
        if (closetMatch.side_image_url) pushView(closetMatch.side_image_url, 'side');
        if (closetMatch.top_image_url) pushView(closetMatch.top_image_url, 'top');
      }
      if (Array.isArray(hydratedMembers) && hydratedMembers.length > 0) {
        hydratedMembers.forEach(handleGroupMember);
      }
      if (effectiveGroupId && allClosetItems.length > 0) {
        allClosetItems.forEach((sibling) => {
          const sibId = sibling.id || sibling._id;
          if (!sibling || sibId === itemId) return;
          if (sibling.group_id !== effectiveGroupId && sibId !== effectiveGroupId) return;
          handleGroupMember(sibling);
        });
      }

      const hostDisplayRole = g.role === 'mid_layer' ? 'mid_layer' : (isHostGroupSet && isSleevelessVestText(resolveGarmentMetadataText(g)) ? 'mid_layer' : normSlot);
      list.push(buildNormalizedGarment(g, normSlot, {
        ...setMeta,
        displayRole: hostDisplayRole,
        url: frontUrl,
        extraViews,
        extraViewMeta,
      }));
    });

    // Sort active garments in physical real-world overlay order:
    // bottom (7) -> top (8) -> dress (9) -> necktie (10) -> belt (11) -> outerwear (12 mid-layer -> 12.5 outer coat) -> shoes (13/14) -> watch/accessory (16)
    list.sort((a, b) => resolveGarmentRenderOrder(a.slot, resolveGarmentMetadataText(a)) - resolveGarmentRenderOrder(b.slot, resolveGarmentMetadataText(b)));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsSignature, hydratedGroupMembers]);

  // Hydrate group_members from GET /closet/{id} if a grouped item arrived from a
  // stale IndexedDB closetStore snapshot without its back/side companion views.
  useEffect(() => {
    let cancelled = false;
    const toFetch = activeGarments.filter((g) => {
      const gid = g.rawItem?.group_id || g.group_id;
      if (!gid || !g.id) return false;
      if (hydratedFetchedRef.current.has(g.id)) return false;
      const isSetItem = Boolean(g.is_group_set || g.rawItem?.is_group_set);
      if (isSetItem) {
        const presentInGroup = activeGarments.filter((x) => x.group_id === gid).length;
        if (presentInGroup >= (g.group_piece_count || 2) && Array.isArray(g.extraViews) && g.extraViews.length > 0) {
          return false;
        }
        return presentInGroup < 2;
      }
      if (Array.isArray(g.extraViews) && g.extraViews.length > 0) return false;
      return true;
    });
    if (toFetch.length === 0) return undefined;
    toFetch.forEach((g) => {
      hydratedFetchedRef.current.add(g.id);
      Promise.resolve(closetApi?.getItem?.(g.id))
        .then((res) => {
          if (cancelled || !Array.isArray(res?.group_members) || res.group_members.length === 0) return;
          setHydratedGroupMembers((prev) => (
            prev[g.id] ? prev : { ...prev, [g.id]: res.group_members }
          ));
        })
        .catch(() => {
          // Leave in fetched ref to avoid retry loops on offline/404 items
        });
    });
    return () => {
      cancelled = true;
    };
  }, [activeGarments]);

  const isGarmentVisible = useCallback(
    (g) => {
      if (!g) return false;
      if (Object.prototype.hasOwnProperty.call(layerVisibility, g.id)) {
        return Boolean(layerVisibility[g.id]);
      }
      if (Object.prototype.hasOwnProperty.call(layerVisibility, g.slot)) {
        return Boolean(layerVisibility[g.slot]);
      }
      return true;
    },
    [layerVisibility]
  );

  const [studioGarmentsReady, setStudioGarmentsReady] = useState(false);
  const hasRevealedStudioRef = useRef(false);
  const [avatarShadowTick, setAvatarShadowTick] = useState(0);
  const handleAvatarSceneUpdated = useCallback(() => {
    setAvatarShadowTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!isDialogOpen) {
      hasRevealedStudioRef.current = false;
      setStudioGarmentsReady(false);
      return undefined;
    }
    if (hasRevealedStudioRef.current) {
      return undefined;
    }
    const preloadTargets = activeGarments.filter((g) => isGarmentVisible(g) && g?.url);
    if (preloadTargets.length === 0) {
      hasRevealedStudioRef.current = true;
      setStudioGarmentsReady(true);
      return undefined;
    }

    let cancelled = false;
    setStudioGarmentsReady(false);
    const reveal = () => {
      if (cancelled) return;
      hasRevealedStudioRef.current = true;
      setStudioGarmentsReady(true);
    };
    const safetyTimer = setTimeout(reveal, 3500);
    preloadGarmentTextures(preloadTargets).then(reveal, reveal);

    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDialogOpen, itemsSignature]);

  const activeShoe = useMemo(
    () => activeGarments.find((g) => g.slot === 'shoes' && isGarmentVisible(g)),
    [activeGarments, isGarmentVisible]
  );
  const shoeLayout = useShoePhotoLayout(activeShoe?.url);
  const activeShoeSpec = useMemo(() => {
    if (!activeShoe) return null;
    const shoeText = resolveGarmentMetadataText(activeShoe);
    return resolveNormalizedFootwearSpec(activeShoe, { garmentText: shoeText, photoLayout: shoeLayout });
  }, [activeShoe, shoeLayout]);

  // Worn footwear drives the foot pose (heels) and lifts the whole figure off the floor
  const footPose = useMemo(() => {
    if (!activeShoeSpec) return null;
    return computeFootPose(isMale, activeShoeSpec.heelHeight, activeShoeSpec.soleThickness);
  }, [activeShoeSpec, isMale]);

  const hasOuterwear = useMemo(() => {
    return activeGarments.some((g) => g.slot === 'outerwear' && isGarmentVisible(g));
  }, [activeGarments, isGarmentVisible]);

  const hasSleevedOuterwear = useMemo(() => {
    return activeGarments.some(
      (g) =>
        g.slot === 'outerwear' &&
        isGarmentVisible(g) &&
        !isSleevelessVestText(resolveGarmentMetadataText(g))
    );
  }, [activeGarments, isGarmentVisible]);

  // Compute covered body zones from visible garments so AvatarMesh3D retracts covered skin
  const coveredZones = useMemo(() => {
    const visibleGarments = activeGarments.filter(isGarmentVisible);
    const visibleSlots = new Set(visibleGarments.map((g) => g.slot));
    const visibleSubtypes = new Set(
      visibleGarments.map((g) =>
        detectGarmentArchetypeSubtype({
          garmentText: resolveGarmentMetadataText(g),
          rawSlot: g.slot,
          garment: g,
        })
      )
    );
    const hasJumpsuit = ['jumpsuit', 'romper', 'overalls'].some((st) => visibleSubtypes.has(st));
    const hasSwimwear = ['swimsuit', 'bikini', 'bodysuit'].some((st) => visibleSubtypes.has(st));
    const hasCape = ['cape', 'poncho', 'shawl'].some((st) => visibleSubtypes.has(st));
    const hasSocks = ['socks', 'tights', 'stockings', 'leg_warmers'].some((st) => visibleSubtypes.has(st));
    const hasJewelry = ['necklace', 'choker', 'earrings', 'bracelet', 'ring'].some((st) => visibleSubtypes.has(st));
    const upperGarmentTexts = visibleGarments
      .filter((g) => ['top', 'outerwear', 'dress'].includes(g.slot))
      .map((g) => resolveGarmentMetadataText(g));
    const isStrapless = upperGarmentTexts.length > 0 && upperGarmentTexts.every((txt) =>
      /(?:^|[^\p{L}\p{N}])(?:strapless|tube|bandeau|corset|bustier|sweetheart|[הו]?(?:סטרפלס|בנדו|קורסט|מחוך|בוסטייה|טיוב))(?=$|[^\p{L}\p{N}])/iu.test(txt)
    );
    const isSleeveless = isStrapless || (upperGarmentTexts.length > 0 && upperGarmentTexts.every((txt) =>
      /(?:^|[^\p{L}\p{N}])(?:singlet|tank|vest|sleeveless|cami|camisole|halter|[הו]?(?:גופי(?:ה|יה|ית|יות)|אפודה|וסט))(?=$|[^\p{L}\p{N}])/iu.test(txt)
    ));

    let bottomMinY = Infinity;
    visibleGarments
      .filter((g) => {
        if (g.slot === 'bottom' || g.slot === 'dress') return true;
        const st = detectGarmentArchetypeSubtype({
          garmentText: resolveGarmentMetadataText(g),
          rawSlot: g.slot,
          garment: g,
        });
        return ['jumpsuit', 'romper', 'overalls', 'tights'].includes(st);
      })
      .forEach((g) => {
        const txt = resolveGarmentMetadataText(g);
        const st = detectGarmentArchetypeSubtype({ garmentText: txt, rawSlot: g.slot, garment: g });
        let minY = 0.10;
        if (st === 'jumpsuit' || st === 'overalls' || st === 'tights') {
          minY = 0.08;
        } else if (st === 'romper') {
          minY = isMale ? 0.56 : 0.54;
        } else if (st === 'swimsuit' || st === 'bikini' || st === 'bodysuit') {
          minY = isMale ? 0.72 : 0.70;
        } else if (g.slot === 'dress') {
          minY = resolveGarmentLength({ garment: g, garmentText: txt, slot: 'dress', isMale })?.yBottom ?? 0.48;
        } else {
          const isSkirt = hasUnicodeTerm(txt, RE_SKIRT_TERMS);
          minY = resolveBottomLength({ garment: g, garmentText: txt, isMale, isSkirt })?.yBottom ?? (isSkirt ? 0.45 : 0.10);
        }
        if (minY < bottomMinY) bottomMinY = minY;
      });

    const hasHoodedGarment = activeGarments.some(
      (g) => isGarmentVisible(g) && isGarmentItemHooded(g)
    );

    const activeGloves = activeGarments.find((g) => g.slot === 'gloves' && isGarmentVisible(g));
    const gloveSpec = activeGloves ? resolveGloveSpec(activeGloves) : null;
    const gloveWristY = isMale ? 1.020 : 0.940;

    const bandanaOverride = controlledBandanaStyle !== null ? controlledBandanaStyle : internalBandanaStyle;

    // Open-crown headbands, visors, fascinators, and pillbox hats leave the avatar's top hair intact;
    // full-crown hats, bandanas, & hijabs retract/hide hair.
    const visibleHeadwear = visibleGarments.filter((g) => g.slot === 'headwear');
    const hasHijab = visibleHeadwear.some((g) => isHijabGarment(resolveGarmentMetadataText(g), g));
    const hasClosedCrownHeadwear = hasHijab || visibleHeadwear.some((g) => {
      const bandanaKind = classifyBandanaHeadwearStyle(g);
      if (bandanaKind) {
        return (bandanaOverride || bandanaKind) === 'full';
      }
      const hwTxt = resolveGarmentMetadataText(g).toLowerCase();
      if (/\b(?:sun\s*visor|visor|fascinator|pillbox|headband|hairband)\b|מצחיית\s*שמש|פסינייטור|פילבוקס|קשת|סרט\s*ראש/iu.test(hwTxt)) {
        return false;
      }
      return true;
    });

    return {
      hasTop: visibleSlots.has('top'),
      hasOuterwear: visibleSlots.has('outerwear'),
      hasDress: visibleSlots.has('dress'),
      hasBottom: visibleSlots.has('bottom'),
      hasJumpsuit,
      hasSwimwear,
      hasCape,
      hasSocks,
      hasJewelry,
      hasShoes: visibleSlots.has('shoes'),
      hasGloves: visibleSlots.has('gloves'),
      gloveStyle: gloveSpec?.style || 'regular',
      gloveCuffY: gloveSpec ? Math.min(isMale ? 1.22 : 1.16, gloveWristY + gloveSpec.cuffLengthM) : undefined,
      shoeKind: activeShoeSpec?.kind || null,
      shoePeepToe: Boolean(activeShoeSpec?.isPeepToe),
      shoeSlingback: Boolean(activeShoeSpec?.isSlingback),
      hasHeadwear: hasClosedCrownHeadwear,
      hasHijab,
      hasHoodOn: Boolean(hasHoodedGarment && hoodMode === 'on'),
      isSleeveless,
      isStrapless,
      bottomMinY: Number.isFinite(bottomMinY) ? bottomMinY : undefined,
      shoeCollar: activeShoeSpec?.collar || 0.128,
    };
  }, [activeGarments, isGarmentVisible, hoodMode, controlledBandanaStyle, internalBandanaStyle, isMale, activeShoeSpec]);

  const defaultBandanaStyle = useMemo(() => {
    for (const g of activeGarments) {
      if (!isGarmentVisible(g) || g.slot !== 'headwear') continue;
      const style = classifyBandanaHeadwearStyle(g);
      if (style) return style;
    }
    return null;
  }, [activeGarments, isGarmentVisible]);

  const hasBandanaGarment = Boolean(defaultBandanaStyle);
  const bandanaStyleOverride = controlledBandanaStyle !== null ? controlledBandanaStyle : internalBandanaStyle;
  const effectiveBandanaStyle = hasBandanaGarment ? (bandanaStyleOverride || defaultBandanaStyle || 'full') : null;

  const activeHeadwearSignature = useMemo(
    () =>
      activeGarments
        .filter((g) => g.slot === 'headwear')
        .map((g) => g.id || g.url || '')
        .join('|'),
    [activeGarments]
  );

  useEffect(() => {
    if (controlledBandanaStyle === null) {
      setInternalBandanaStyle(null);
    }
  }, [activeHeadwearSignature, controlledBandanaStyle]);

  const handleToggleBandanaStyle = useCallback(() => {
    if (!hasBandanaGarment) return;
    const next = effectiveBandanaStyle === 'full' ? 'folded' : 'full';
    if (controlledBandanaStyle === null) {
      setInternalBandanaStyle(next);
    }
    onBandanaStyleChange?.(next);
  }, [hasBandanaGarment, effectiveBandanaStyle, controlledBandanaStyle, onBandanaStyleChange]);

  const hasHoodedGarment = useMemo(
    () => activeGarments.some((g) => isGarmentVisible(g) && isGarmentItemHooded(g)),
    [activeGarments, isGarmentVisible]
  );

  const hasCollaredTop = useMemo(
    () => activeGarments.some((g) => isGarmentVisible(g) && isGarmentItemCollared(g)),
    [activeGarments, isGarmentVisible]
  );

  const hasNecktie = useMemo(
    () => activeGarments.some((g) => isGarmentVisible(g) && isGarmentItemNecktie(g)),
    [activeGarments, isGarmentVisible]
  );

  const effectiveCollarMode = collarModeOverride || (hasNecktie ? 'buttoned' : 'open');

  useEffect(() => {
    setCollarModeOverride(null);
  }, [itemsSignature, hasNecktie]);

  const evalClosetItems = useMemo(
    () => closetItems || closetStore.getSnapshot?.().items || [],
    [closetItems]
  );
  const isStandaloneItemView = Boolean(standaloneMode) || (!outfit && activeGarments.length <= 1);
  const aestheticEval = useOutfitEvaluation(activeGarments, {
    weather: weather || outfit?.weather || null,
    occasion: occasion || outfit?.occasion || 'daily',
    location,
    closetItems: evalClosetItems,
    initialEvaluation: outfit?.aesthetic_evaluation || null,
    enabled: !isStandaloneItemView,
  });

  const tightOverLooseConflict = aestheticEval?.tightOverLooseConflict || null;

  const { affectedItemIdsSet, affectedRolesSet } = useMemo(() => {
    const ids = new Set();
    const roles = new Set();
    (aestheticEval?.issues || []).forEach((iss) => {
      (iss.affected_item_ids || []).forEach((id) => ids.add(String(id)));
      (iss.affected_roles || []).forEach((r) => roles.add(String(r)));
    });
    return { affectedItemIdsSet: ids, affectedRolesSet: roles };
  }, [aestheticEval]);

  const hairProps = useMemo(() => {
    return resolveHairProperties(activeHair, isMale);
  }, [activeHair, isMale]);

  const morphInfluences = useMemo(() => {
    return computeMorphInfluences({
      height: activeMeasurements?.height,
      shoulders: activeMeasurements?.shoulders,
      chest: activeMeasurements?.chest,
      waist: activeMeasurements?.waist,
      hip: activeMeasurements?.hip || activeMeasurements?.hips,
      armLength: activeMeasurements?.armLength || activeMeasurements?.arm_length,
      inseam: activeMeasurements?.inseam,
      isMale,
      shapeParams: activeShapeParams,
      hair: activeHair,
    });
  }, [activeMeasurements, isMale, activeShapeParams, activeHair]);

  const shadowBakeKey = useMemo(() => {
    const garmentsSig = activeGarments
      .map((g) => `${g.slot}:${g.id}:${isGarmentVisible(g) ? 1 : 0}`)
      .join('|');
    const morphSig = Object.entries(morphInfluences || {})
      .map(([k, v]) => `${k}:${Number(v || 0).toFixed(3)}`)
      .join(',');
    return [
      studioGarmentsReady ? 1 : 0,
      showAvatar ? 1 : 0,
      isMale ? 1 : 0,
      hoodMode || 'off',
      effectiveCollarMode || 'open',
      effectiveBandanaStyle || 'none',
      Number(footPose?.groupLift || 0).toFixed(3),
      avatarShadowTick,
      garmentsSig,
      morphSig,
    ].join(';');
  }, [
    studioGarmentsReady,
    showAvatar,
    isMale,
    hoodMode,
    effectiveCollarMode,
    effectiveBandanaStyle,
    footPose?.groupLift,
    avatarShadowTick,
    activeGarments,
    isGarmentVisible,
    morphInfluences,
  ]);

  // Synchronized metric transform group: locks avatar and garments in 1:1 scale & floor alignment
  // In standalone Garment Studio mode (!showAvatar), keep canonical 1:1 framing so hidden
  // avatar height/tall morphs never shift standalone garments out of the camera center.
  const avatarMetricTransform = useMemo(() => {
    if (!showAvatar) {
      return {
        scale: [1, 1, 1],
        position: [0, coveredZones.hasShoes ? 0.0081 : 0, 0],
      };
    }
    return getAvatarMetricTransform({
      isMale,
      height: activeMeasurements?.height,
      morphInfluences,
    });
  }, [showAvatar, coveredZones.hasShoes, isMale, activeMeasurements?.height, morphInfluences]);

  const toggleLayer = useCallback((garmentOrId) => {
    const targetId = typeof garmentOrId === 'object' ? garmentOrId.id : garmentOrId;
    const targetSlot = typeof garmentOrId === 'object' ? garmentOrId.slot : null;
    setLayerVisibility((prev) => {
      const current = Object.prototype.hasOwnProperty.call(prev, targetId)
        ? Boolean(prev[targetId])
        : (targetSlot && Object.prototype.hasOwnProperty.call(prev, targetSlot) ? Boolean(prev[targetSlot]) : true);
      const next = { ...prev, [targetId]: !current };
      if (targetSlot && Object.prototype.hasOwnProperty.call(next, targetSlot)) {
        delete next[targetSlot];
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!showAvatar) {
      setCameraPreset('garment');
    }
  }, [showAvatar]);

  const handleResetCamera = useCallback(() => {
    setAutoRotate(false);
    setCameraPreset('reset');
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  }, []);

  // Handle clicking a garment card in the Outfit Layers rack
  const handleItemCardClick = useCallback((garment) => {
    if (onItemClick) {
      onItemClick(garment.rawItem || garment);
      return;
    }
    const targetId = garment?.id;
    if (targetId && String(targetId).trim()) {
      handleOpenChange(false);
      navigate(`/closet/${targetId}`);
    }
  }, [onItemClick, handleOpenChange, navigate]);

  const outfitName = outfit?.name || t('dressing_room_3d.default_outfit', { defaultValue: 'Current Outfit' });

  const primarySlot = useMemo(() => {
    const visibleGarments = activeGarments.filter(isGarmentVisible);
    const hasUpperPiece = visibleGarments.some((g) => g.slot === 'top' || g.slot === 'outerwear');
    const hasLowerPiece = visibleGarments.some((g) => g.slot === 'bottom');
    if (hasUpperPiece && hasLowerPiece) {
      return 'full';
    }
    const normFocused = focusedSlot ? (normalizeGarmentRole(focusedSlot, focusedSlot, focusedSlot) || focusedSlot) : null;
    if (normFocused && GARMENT_CAMERA_TARGETS[normFocused]) {
      if (normFocused === 'headwear' && coveredZones.hasHijab) return 'hijab';
      return normFocused;
    }
    if (visibleGarments.length > 1) {
      return 'full';
    }
    const singleGarment = visibleGarments[0] || activeGarments[0];
    const slot = singleGarment?.slot || 'full';
    if (singleGarment) {
      const subtype = detectGarmentArchetypeSubtype({
        garmentText: resolveGarmentMetadataText(singleGarment),
        rawSlot: slot,
        garment: singleGarment,
      });
      if (['jumpsuit', 'romper', 'overalls'].includes(subtype)) return 'jumpsuit';
      if (['cape', 'poncho', 'shawl'].includes(subtype)) return 'cape';
      if (['swimsuit', 'bikini', 'bodysuit'].includes(subtype) && slot === 'dress') return 'swimsuit';
      if (['socks', 'tights'].includes(subtype)) return 'socks';
      if (GARMENT_CAMERA_TARGETS[subtype] && ['bowtie', 'scarf', 'necklace', 'choker', 'earrings', 'bracelet', 'ring'].includes(subtype)) {
        return subtype;
      }
    }
    if (slot === 'headwear' && coveredZones.hasHijab) return 'hijab';
    return slot;
  }, [focusedSlot, activeGarments, isGarmentVisible, coveredZones.hasHijab]);

  const initialCamConfig = useMemo(() => {
    return (!showAvatar && GARMENT_CAMERA_TARGETS[primarySlot])
      ? GARMENT_CAMERA_TARGETS[primarySlot]
      : GARMENT_CAMERA_TARGETS.full;
  }, [showAvatar, primarySlot]);

  const cameraProps = useMemo(() => ({
    position: initialCamConfig.pos,
    fov: 42,
    near: 0.1,
    far: 20,
  }), [initialCamConfig]);

  const glProps = useMemo(() => ({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
    failIfMajorPerformanceCaveat: false,
    toneMapping: THREE.NeutralToneMapping,
    toneMappingExposure: 1.08,
  }), []);

  const handlePointerDown = useCallback(() => {
    setCameraPreset(null);
  }, []);

  const studioContent = (
    <>
      {/* ─── Top Studio Header Bar (Creamy Luxury Boutique) ─── */}
      <header className="relative z-20 flex items-center justify-between gap-2 px-3 sm:px-5 py-3 bg-[#FAF8F5] border-b border-[#E8E1D5]">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 overflow-hidden">
          <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-primary-brand/10 border border-primary-brand/30 flex items-center justify-center text-primary-brand shadow-sm">
            <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0 flex-1 overflow-hidden">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#1C2024] tracking-wide truncate">
                {t('dressing_room_3d.title', { defaultValue: '3D Try-On Dressing Room' })}
              </h2>
            </div>
            <p className="text-xs text-[#6B7280] truncate">
              {outfitName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleFullscreen}
            className="text-[#6B7280] hover:text-[#111827] hover:bg-[#EFEAE0] rounded-lg h-8 w-8 shrink-0"
            title={isFullscreen ? t('dressing_room_3d.exit_fullscreen', { defaultValue: 'Exit full screen' }) : t('dressing_room_3d.fullscreen', { defaultValue: 'Full screen' })}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </Button>
          {!embedded && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => handleOpenChange(false)}
              className="text-[#6B7280] hover:text-rose-600 hover:bg-rose-50 rounded-lg h-8 w-8 shrink-0 transition-colors"
              aria-label={t('common.close', { defaultValue: 'Close' })}
              data-testid="dressing-room-3d-close-btn"
            >
              <X className="w-5 h-5" />
            </Button>
          )}
        </div>
      </header>

      {/* ─── Main 3D Viewport & Overlay Controls ─── */}
      <div className="relative flex-1 w-full h-full overflow-hidden select-none bg-[#FAF7F2]">
          <ErrorBoundary
            title={t('dressing_room_3d.errorTitle', { defaultValue: '3D Studio' })}
            description={t('dressing_room_3d.errorDesc', { defaultValue: 'An unexpected 3D loading error occurred. Tap to retry.' })}
            onReset={() => {
              setIsContextLost(false);
              try {
                useGLTF.clear();
              } catch {}
              setCanvasKey((k) => k + 1);
            }}
          >
          <Suspense
            fallback={(
              <div className="absolute inset-0 flex items-center justify-center text-xs font-semibold text-[#6B7280]" data-testid="dressing-room-3d-loading">
                {t('dressing_room_3d.loading', { defaultValue: 'Preparing your 3D studio…' })}
              </div>
            )}
          >
          <Canvas
            key={`dressing-room-canvas-${canvasKey}`}
            shadows={{ type: THREE.PCFShadowMap }}
            dpr={[1, typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1]}
            camera={cameraProps}
            gl={glProps}
            className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
            onPointerDown={handlePointerDown}
            onCreated={handleCanvasCreated}
          >
            {/* Creamy boutique background */}
            <color attach="background" args={['#FAF7F2']} />

            {/* 360° Neutral Boutique Studio Lighting calibrated for Three.js r187 physical 1/π BRDF & Khronos NeutralToneMapping */}
            <ambientLight intensity={2.15} color="#FFFFFF" />
            <hemisphereLight args={['#FFFFFF', '#F3F1EC', 1.1]} />

            {/* Key Spotlight (decay={0} prevents r155+ 1/d^2 98% attenuation at 4.4m studio camera distance) */}
            <spotLight
              position={[2.5, 3.5, 3.0]}
              angle={0.62}
              penumbra={0.85}
              decay={0}
              intensity={1.35}
              color="#FFFFFF"
              castShadow
              shadow-mapSize-width={1024}
              shadow-mapSize-height={1024}
              shadow-bias={-0.0001}
              shadow-normalBias={0.02}
            />

            {/* Left-Front & Lateral Studio Fill Lights (eliminates dark side-wall blind spots without hue shift) */}
            <directionalLight position={[-2.6, 2.2, 2.2]} intensity={0.95} color="#F8FAFF" />
            <directionalLight position={[2.8, 1.8, -0.6]} intensity={0.80} color="#FFFFFF" />

            {/* Neutral Rear Fill & Rim Light (true 1:1 back/hood color fidelity without yellow-brown cast) */}
            <directionalLight position={[0, 2.5, -2.6]} intensity={1.35} color="#FFFFFF" />

            <OrbitControls
              ref={controlsRef}
              makeDefault
              target={initialCamConfig.target}
              minPolarAngle={Math.PI / 6}
              maxPolarAngle={(100 * Math.PI) / 180}
              minDistance={0.5}
              maxDistance={4.2}
              enablePan={true}
              panSpeed={0.8}
              enableRotate={true}
              rotateSpeed={1.0}
              enableDamping={true}
              dampingFactor={0.08}
              autoRotate={false}
            />

            <CameraController
              cameraPreset={cameraPreset}
              setCameraPreset={setCameraPreset}
              controlsRef={controlsRef}
              activeGarmentSlot={primarySlot}
              showAvatar={showAvatar}
              initialTarget={initialCamConfig.target}
              autoRotate={autoRotate}
              onUserInteraction={() => setAutoRotate(false)}
            />

            {/* Freeze spotlight shadow map while only the camera orbits */}
            <StaticShadowMapController shadowKey={shadowBakeKey} />

            {/* Studio pedestal & contact shadow remain stable regardless of garment loading */}
            <StudioPedestal shadowBakeKey={shadowBakeKey} ready={studioGarmentsReady} />

            {/* Shared Metric Space: avatar and garments are wrapped in the exact same metric transform */}
            <group
              position={avatarMetricTransform.position}
              scale={avatarMetricTransform.scale}
              visible={studioGarmentsReady}
            >
              <group position={[0, (!showAvatar && !coveredZones.hasShoes) ? 0 : (footPose?.groupLift || 0), 0]}>
                {/* 3D Realistic Human Avatar (meterScale=false to inherit parent group scale) */}
                {showAvatar && (
                  <SafeAvatarWrapper resetKey={canvasKey} isMale={isMale}>
                    <Suspense fallback={null}>
                      <AvatarMesh3D
                        isMale={isMale}
                        skinColor={activeSkinColor}
                        hairProps={hairProps}
                        morphInfluences={morphInfluences}
                        footPose={footPose}
                        coveredZones={coveredZones}
                        height={activeMeasurements?.height || (isMale ? 178 : 168)}
                        meterScale={false}
                        castShadow={true}
                        receiveShadow={true}
                        onSceneUpdated={handleAvatarSceneUpdated}
                      />
                    </Suspense>
                  </SafeAvatarWrapper>
                )}

                {/* Active Outfit Garments Worn in 3D Anatomical Fit (ordered strictly innermost to outermost) */}
                {(() => {
                  const slotCounts = {};
                  const sortedGarments = activeGarments.toSorted(
                    (a, b) =>
                      resolveGarmentRenderOrder(a.slot, resolveGarmentMetadataText(a)) -
                      resolveGarmentRenderOrder(b.slot, resolveGarmentMetadataText(b))
                  );
                  const visibleOuterwear = sortedGarments.filter((g) => g.slot === 'outerwear' && isGarmentVisible(g));
                  const hasCoatLayer = visibleOuterwear.length >= 2;
                  return sortedGarments.map((garment) => {
                      const isVisible = isGarmentVisible(garment);
                      const itemIsHooded = isGarmentItemHooded(garment);
                      const intraSlotIndex = isVisible ? (slotCounts[garment.slot] || 0) : 0;
                      if (isVisible) {
                        slotCounts[garment.slot] = intraSlotIndex + 1;
                      }
                      const isOverCoat = garment.slot === 'outerwear' && isVisible && intraSlotIndex > 0;
                      const hasOverCoat =
                        garment.slot === 'outerwear' && isVisible && intraSlotIndex < visibleOuterwear.length - 1;
                      const hasSleevedOverCoat =
                        hasOverCoat &&
                        visibleOuterwear.slice(intraSlotIndex + 1).some(
                          (ow) => !isSleevelessVestText(resolveGarmentMetadataText(ow))
                        );
                      const coatExtraOffset =
                        garment.slot === 'outerwear'
                          ? (intraSlotIndex > 0
                              ? (LAYER_COLLISION_OFFSETS.outer_coat - LAYER_COLLISION_OFFSETS.outerwear) +
                                (intraSlotIndex - 1) * 0.008
                              : 0)
                          : intraSlotIndex * 0.006;
                      return (
                        <SafeGarmentWrapper
                          key={`${garment.slot}-${garment.id}`}
                          slot={garment.slot}
                          garmentId={garment.id}
                          resetKey={`${garment.id}-${hoodMode}-${showAvatar}`}
                        >
                          <Suspense fallback={null}>
                            <GarmentMesh3D
                              garment={garment}
                              slot={garment.slot}
                              isMale={isMale}
                              visible={isVisible}
                              hasOuterwear={hasOuterwear}
                              hasSleevedOuterwear={hasSleevedOuterwear}
                              hasBottom={coveredZones.hasBottom}
                              hasTop={coveredZones.hasTop}
                              hasDress={coveredZones.hasDress}
                              hasJumpsuit={coveredZones.hasJumpsuit}
                              hasNecktie={hasNecktie}
                              hasCollaredTop={hasCollaredTop}
                              collarMode={effectiveCollarMode}
                              shoeKind={coveredZones.shoeKind}
                              shoeCollar={coveredZones.shoeCollar}
                              morphInfluences={morphInfluences}
                              footPose={footPose}
                              showAvatar={showAvatar}
                              standaloneMode={!showAvatar}
                              hoodMode={itemIsHooded ? hoodMode : 'off'}
                              hasHoodOn={coveredZones.hasHoodOn}
                              bandanaStyle={garment.slot === 'headwear' ? effectiveBandanaStyle : null}
                              extraLayerOffset={coatExtraOffset}
                              renderOrderOffset={intraSlotIndex}
                              isOverCoat={isOverCoat}
                              hasOverCoat={hasOverCoat}
                              hasSleevedOverCoat={hasSleevedOverCoat}
                              hasCoatLayer={hasCoatLayer}
                              layeringConflict={tightOverLooseConflict}
                              showConflictHighlight={showConflictHighlight}
                            />
                          </Suspense>
                        </SafeGarmentWrapper>
                      );
                    });
                })()}
              </group>
            </group>
          </Canvas>
          </Suspense>
          </ErrorBoundary>

          {/* ─── Atomic Studio Reveal Overlay (prevents naked-avatar flash while garment textures warm) ─── */}
          {!studioGarmentsReady && !isContextLost && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center pointer-events-none bg-[#F9F8F6]/92">
              <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-white/95 border border-[#E5DFD5] shadow-md text-xs font-medium text-[#1F2937]">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary-brand" />
                <span>{t('dressing_room_3d.loading', { defaultValue: 'Preparing your 3D studio…' })}</span>
              </div>
            </div>
          )}

          {/* ─── WebGL Context Restoring Banner ─── */}
          {isContextLost && (
            <div className="absolute top-16 inset-x-0 z-30 flex justify-center pointer-events-none px-4">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-900/95 text-white text-xs font-medium shadow-lg">
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary-brand" />
                <span>{t('dressing_room_3d.restoring_context', { defaultValue: 'Restoring 3D Studio…' })}</span>
              </div>
            </div>
          )}

          {/* ─── Floating Interaction & Drag Hint ─── */}
          <div className="absolute top-4 start-4 z-10 pointer-events-none">
            <span className="text-[11px] font-medium text-[#4B5563] bg-white/95 px-3 py-1.5 rounded-full border border-[#E5DFD5] shadow-sm flex items-center gap-1.5">
              <RotateCw className="w-3.5 h-3.5 text-primary-brand" />
              {t('dressing_room_3d.drag_hint', { defaultValue: 'Drag to rotate 360° • Scroll / pinch to zoom' })}
            </span>
          </div>

          {/* ─── Bottom Floating Camera Toolbar (Creamy Design) ─── */}
          <div className="absolute bottom-3 sm:bottom-5 inset-x-0 z-10 flex justify-center pointer-events-none px-2 sm:px-4">
            <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 p-1.5 px-2 bg-white/95 rounded-2xl border border-[#E5DFD5] shadow-xl max-w-[calc(100vw-1rem)] sm:max-w-none overflow-x-auto scrollbar-none">
              <Button
                variant={cameraPreset === 'full' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => {
                  setAutoRotate(false);
                  setCameraPreset('full');
                }}
                className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  cameraPreset === 'full'
                    ? 'bg-primary-brand text-white shadow-md'
                    : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                }`}
                title={t('dressing_room_3d.full_body', { defaultValue: 'Full Body' })}
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('dressing_room_3d.full_body', { defaultValue: 'Full Body' })}</span>
              </Button>

              <Button
                variant={cameraPreset === 'upper' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => {
                  setAutoRotate(false);
                  setCameraPreset('upper');
                }}
                className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  cameraPreset === 'upper'
                    ? 'bg-primary-brand text-white shadow-md'
                    : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                }`}
                title={t('dressing_room_3d.upper_body', { defaultValue: 'Upper Body' })}
              >
                <Shirt className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('dressing_room_3d.upper_body', { defaultValue: 'Upper Body' })}</span>
              </Button>

              <Button
                variant={cameraPreset === 'lower' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => {
                  setAutoRotate(false);
                  setCameraPreset('lower');
                }}
                className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  cameraPreset === 'lower'
                    ? 'bg-primary-brand text-white shadow-md'
                    : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                }`}
                title={t('dressing_room_3d.lower_body', { defaultValue: 'Lower Body' })}
              >
                <Footprints className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('dressing_room_3d.lower_body', { defaultValue: 'Lower Body' })}</span>
              </Button>

              <Button
                variant={cameraPreset === 'side' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => {
                  setAutoRotate(false);
                  setCameraPreset('side');
                }}
                className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  cameraPreset === 'side'
                    ? 'bg-primary-brand text-white shadow-md'
                    : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                }`}
                title={t('dressing_room_3d.side_view', { defaultValue: 'Side view' })}
                data-testid="camera-side-btn"
              >
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('dressing_room_3d.side_view', { defaultValue: 'Side view' })}</span>
              </Button>

              <Button
                variant={cameraPreset === 'back' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => {
                  setAutoRotate(false);
                  setCameraPreset('back');
                }}
                className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  cameraPreset === 'back'
                    ? 'bg-primary-brand text-white shadow-md'
                    : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                }`}
                title={t('dressing_room_3d.back_view', { defaultValue: 'Back view' })}
                data-testid="camera-back-btn"
              >
                <RotateCw className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t('dressing_room_3d.back_view', { defaultValue: 'Back view' })}</span>
              </Button>

              {hasHoodedGarment && (
                <>
                  <div className="h-4 w-px bg-[#E5DFD5] mx-1 shrink-0" />
                  <Button
                    type="button"
                    variant={hoodMode === 'on' ? 'default' : 'ghost'}
                    size="sm"
                    onClick={() => setHoodMode((prev) => (prev === 'on' ? 'off' : 'on'))}
                    className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                      hoodMode === 'on'
                        ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-md'
                        : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                    }`}
                    data-testid="toggle-hood-mode-btn"
                    title={
                      hoodMode === 'on'
                        ? t('dressing_room_3d.hood_on', { defaultValue: 'Hood On' })
                        : t('dressing_room_3d.hood_off', { defaultValue: 'Hood Off' })
                    }
                    aria-label={
                      hoodMode === 'on'
                        ? t('dressing_room_3d.hood_on', { defaultValue: 'Hood On' })
                        : t('dressing_room_3d.hood_off', { defaultValue: 'Hood Off' })
                    }
                  >
                    <svg
                      className={`w-3.5 h-3.5 shrink-0 ${hoodMode === 'on' ? 'text-amber-100' : 'text-amber-700'}`}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 19c0-5 2-13 7-13s7 8 7 13" />
                      <path d="M8.5 19a3.5 5 0 0 1 7 0" />
                      <path d="M4 19h16" />
                    </svg>
                    <span className="hidden sm:inline">
                      {hoodMode === 'on'
                        ? t('dressing_room_3d.hood_on', { defaultValue: 'Hood On' })
                        : t('dressing_room_3d.hood_off', { defaultValue: 'Hood Off' })}
                    </span>
                  </Button>
                </>
              )}

              {hasCollaredTop && (
                <>
                  <div className="h-4 w-px bg-[#E5DFD5] mx-1 shrink-0" />
                  <Button
                    type="button"
                    variant={effectiveCollarMode === 'buttoned' ? 'default' : 'ghost'}
                    size="sm"
                    onClick={() =>
                      setCollarModeOverride(effectiveCollarMode === 'buttoned' ? 'open' : 'buttoned')
                    }
                    className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                      effectiveCollarMode === 'buttoned'
                        ? 'bg-[#1B4D3E] hover:bg-[#153D31] text-white shadow-md'
                        : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                    }`}
                    data-testid="toggle-collar-mode-btn"
                    title={
                      effectiveCollarMode === 'buttoned'
                        ? t('dressing_room_3d.collar_buttoned_tooltip', { defaultValue: 'Collar Buttoned — click to open collar' })
                        : t('dressing_room_3d.collar_open_tooltip', { defaultValue: 'Collar Open — click to button collar' })
                    }
                    aria-label={
                      effectiveCollarMode === 'buttoned'
                        ? t('dressing_room_3d.collar_buttoned', { defaultValue: 'Collar Buttoned' })
                        : t('dressing_room_3d.collar_open', { defaultValue: 'Collar Open' })
                    }
                  >
                    <svg
                      className={`w-3.5 h-3.5 shrink-0 ${effectiveCollarMode === 'buttoned' ? 'text-emerald-200' : 'text-[#1B4D3E]'}`}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M8 4h8l2 5-6 3-6-3 2-5Z" />
                      <path d="M12 12v8" />
                      <path d="M6 9l-2 2v9h16v-9l-2-2" />
                    </svg>
                    <span className="hidden sm:inline">
                      {effectiveCollarMode === 'buttoned'
                        ? t('dressing_room_3d.collar_buttoned', { defaultValue: 'Collar Buttoned' })
                        : t('dressing_room_3d.collar_open', { defaultValue: 'Collar Open' })}
                    </span>
                  </Button>
                </>
              )}

              {hasBandanaGarment && (
                <>
                  <div className="h-4 w-px bg-[#E5DFD5] mx-1 shrink-0" />
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleToggleBandanaStyle}
                    className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                      effectiveBandanaStyle === 'full'
                        ? 'bg-[#1B4D3E] hover:bg-[#153D31] text-white shadow-md'
                        : 'bg-amber-600 hover:bg-amber-700 text-white shadow-md'
                    }`}
                    data-testid="toggle-bandana-style-btn"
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
                  >
                    <svg
                      className="w-3.5 h-3.5 shrink-0 text-white/95"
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
                    <span className="text-[11px] sm:text-xs">
                      {effectiveBandanaStyle === 'full'
                        ? t('dressing_room_3d.bandana_full', { defaultValue: 'Full Bandana' })
                        : t('dressing_room_3d.bandana_folded', { defaultValue: 'Folded Band' })}
                    </span>
                  </Button>
                </>
              )}

              {tightOverLooseConflict && (
                <>
                  <div className="h-4 w-px bg-[#E5DFD5] mx-1 shrink-0" />
                  <Button
                    type="button"
                    variant={showConflictHighlight ? 'default' : 'ghost'}
                    size="sm"
                    onClick={() => setShowConflictHighlight((prev) => !prev)}
                    className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                      showConflictHighlight
                        ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-md'
                        : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                    }`}
                    data-testid="toggle-conflict-highlight-btn"
                    title={t('aesthetics.toggleHighlight', { defaultValue: 'Highlight Layering Fit Conflict' })}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">
                      {t('aesthetics.needsAttention', { defaultValue: 'Needs Attention' })}
                    </span>
                  </Button>
                </>
              )}

              <div className="h-4 w-px bg-[#E5DFD5] mx-1 shrink-0" />

              {/* Toggle Avatar / Garment-Only view (Zara 3D style) */}
              <Button
                type="button"
                variant={!showAvatar ? 'default' : 'ghost'}
                size="sm"
                onClick={handleToggleAvatar}
                className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  !showAvatar
                    ? 'bg-primary-brand text-white shadow-md'
                    : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                }`}
                data-testid="toggle-avatar-btn"
                title={showAvatar ? t('dressing_room_3d.view_garment_only', { defaultValue: 'View Garment Only (Without Avatar)' }) : t('dressing_room_3d.show_avatar', { defaultValue: 'Show Avatar' })}
                aria-label={showAvatar ? t('dressing_room_3d.view_garment_only', { defaultValue: 'View Garment Only (Without Avatar)' }) : t('dressing_room_3d.show_avatar', { defaultValue: 'Show Avatar' })}
              >
                <User className={`w-3.5 h-3.5 shrink-0 ${!showAvatar ? 'opacity-80' : 'text-primary-brand'}`} />
                <span className="hidden sm:inline">
                  {showAvatar
                    ? t('dressing_room_3d.garment_only', { defaultValue: 'Garment Only' })
                    : t('dressing_room_3d.show_avatar', { defaultValue: 'Show Avatar' })}
                </span>
              </Button>

              <div className="h-4 w-px bg-[#E5DFD5] mx-1 shrink-0" />

              <Button
                variant={autoRotate ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setAutoRotate((prev) => !prev)}
                className={`text-xs font-semibold rounded-xl px-2.5 sm:px-3 py-1.5 h-8 flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-all ${
                  autoRotate
                    ? 'bg-primary-brand text-white shadow-md'
                    : 'text-[#374151] hover:text-[#111827] hover:bg-[#F5F2EB]'
                }`}
                title={t('dressing_room_3d.auto_rotate', { defaultValue: '360° Rotate' })}
              >
                <RotateCw className={`w-3.5 h-3.5 shrink-0 ${autoRotate ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{t('dressing_room_3d.auto_rotate', { defaultValue: '360° Rotate' })}</span>
              </Button>

              <Button
                variant="ghost"
                size="sm"
                onClick={handleResetCamera}
                className="text-xs font-semibold text-[#4B5563] hover:text-[#111827] hover:bg-[#F5F2EB] rounded-xl px-2.5 py-1.5 h-8 flex items-center gap-1 shrink-0 whitespace-nowrap"
                title={t('dressing_room_3d.reset_view', { defaultValue: 'Reset View' })}
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
                <span className="hidden sm:inline">{t('dressing_room_3d.reset_view', { defaultValue: 'Reset' })}</span>
              </Button>
            </div>
          </div>

          {/* ─── Aesthetic & Layering Conflict HUD Overlay ─── */}
          {!isStandaloneItemView && aestheticEval && (aestheticEval.issues.length > 0 || aestheticEval.wardrobe_gap_note) && (
            <div className="absolute bottom-20 start-4 z-30 max-w-xs sm:max-w-sm max-h-[60%] overflow-y-auto pointer-events-auto">
              <OutfitAestheticNotice
                evaluation={aestheticEval}
                compact={true}
                outfitItems={activeGarments}
                closetItems={evalClosetItems}
                onReplaceItem={onReplaceItem}
              />
            </div>
          )}

          {/* ─── Side Garment Rack & Layer Toggle Drawer ─── */}
          {activeGarments.length > 0 && (
            <aside
              className={`absolute top-4 end-4 z-20 transition-all duration-300 flex flex-col ${
                showRack ? 'w-64 sm:w-72 max-h-[calc(100%-100px)]' : 'w-auto'
              }`}
            >
              <div className="bg-white/95 rounded-2xl border border-[#E5DFD5] shadow-xl p-3 flex flex-col gap-2.5 overflow-hidden">
                <div className="flex items-center justify-between pb-1 border-b border-[#EAE3D6]">
                  <button
                    type="button"
                    onClick={() => setShowRack((prev) => !prev)}
                    className="flex items-center gap-2 text-xs font-bold text-[#1F2937] hover:text-primary-brand transition-colors cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-primary-brand" />
                    {showRack && (
                      <>
                        <span>{t('dressing_room_3d.garments', { defaultValue: 'Outfit Layers' })}</span>
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-[#F3EFE8] text-[#4B5563] border-[#E5DFD5]">
                          {activeGarments.length}
                        </Badge>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRack((prev) => !prev)}
                    className="p-1 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#F5F2EB] transition-colors"
                    aria-label={t('dressing_room_3d.garments', { defaultValue: 'Outfit Layers' })}
                  >
                    {showRack ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                  </button>
                </div>

                {showRack && (
                  <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[46vh] pe-1 scrollbar-thin scrollbar-thumb-[#D8D0C5]">
                    {activeGarments.map((g) => {
                      const isVisible = isGarmentVisible(g);
                      const hasConflict =
                        affectedItemIdsSet.has(String(g.id)) ||
                        affectedRolesSet.has(String(g.slot));
                      return (
                        <div
                          key={`rack-${g.slot}-${g.id}`}
                          onClick={() => handleItemCardClick(g)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleItemCardClick(g);
                            }
                          }}
                          title={t('dressing_room_3d.view_item_details', { defaultValue: 'View item details' })}
                          className={`group flex items-center justify-between p-2 rounded-xl transition-all border cursor-pointer select-none ${
                            isVisible
                              ? hasConflict
                                ? 'bg-amber-50/90 border-amber-400 text-[#1F2937] hover:bg-amber-50 hover:border-amber-500 shadow-xs'
                                : 'bg-[#FAF8F5] border-[#E8E1D5] text-[#1F2937] hover:bg-white hover:border-primary-brand/50 hover:shadow-sm'
                              : 'bg-[#F5F2EB]/50 border-[#E8E1D5]/40 text-[#9CA3AF] opacity-60'
                          }`}
                          data-testid={`rack-item-${g.slot}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="w-9 h-9 rounded-lg bg-white border border-[#E5DFD5] flex items-center justify-center overflow-hidden shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                              {g.url ? (
                                <img
                                  src={g.url}
                                  alt={g.name}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <Shirt className="w-4 h-4 text-[#9CA3AF]" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-semibold truncate leading-tight group-hover:text-primary-brand transition-colors">
                                {g.name}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                <span className="text-[9px] uppercase tracking-wider text-primary-brand font-medium">
                                  {labelForRole(g.displayRole || g.slot, t, g)}
                                </span>
                                {g.is_group_set && g.group_name && (
                                  <span
                                    className="text-[9px] font-medium text-[#4B5563] bg-[#F3EFE8] border border-[#E5DFD5] px-1.5 py-0.2 rounded-full truncate max-w-[140px]"
                                    title={g.group_name}
                                    data-testid={`rack-set-badge-${g.id}`}
                                  >
                                    {g.group_name}
                                  </span>
                                )}
                                {hasConflict && (
                                  <span
                                    className="inline-flex items-center gap-0.5 text-[9px] font-semibold text-amber-800 bg-amber-200/70 px-1.5 py-0.2 rounded-full"
                                    data-testid={`rack-warning-${g.slot}`}
                                  >
                                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                    <span>{t('aesthetics.needsAttention', { defaultValue: 'Needs Attention' })}</span>
                                  </span>
                                )}
                                <ExternalLink className="w-2.5 h-2.5 text-[#9CA3AF] group-hover:text-primary-brand opacity-0 group-hover:opacity-100 transition-opacity" />
                              </div>
                            </div>
                          </div>

                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLayer(g);
                            }}
                            className="h-7 w-7 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#EFEAE0] shrink-0 ms-1"
                            title={isVisible ? t('dressing_room_3d.hide_item', { defaultValue: 'Hide item' }) : t('dressing_room_3d.show_item', { defaultValue: 'Show item' })}
                            aria-label={isVisible ? t('dressing_room_3d.hide_item', { defaultValue: 'Hide item' }) : t('dressing_room_3d.show_item', { defaultValue: 'Show item' })}
                          >
                            {isVisible ? <Eye className="w-3.5 h-3.5 text-primary-brand" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </aside>
          )}
      </div>
    </>
  );

  if (embedded) {
    if (!isDialogOpen) return null;
    return (
      <div
        ref={containerRef}
        className="fixed inset-0 w-full h-full overflow-hidden bg-[#FAF7F2] flex flex-col text-[#1C2024]"
        data-testid="dressing-room-3d-dialog"
      >
        {studioContent}
      </div>
    );
  }

  return (
    <Dialog open={isDialogOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        ref={containerRef}
        onFocusOutside={(e) => e.preventDefault()}
        className="!fixed !inset-0 !left-0 !top-0 !translate-x-0 !translate-y-0 !w-full !h-full !max-w-none !max-h-none !rounded-none sm:!inset-auto sm:!left-[50%] sm:!top-[50%] sm:!-translate-x-1/2 sm:!-translate-y-1/2 sm:!w-[96vw] sm:!h-[92vh] sm:!max-h-[92vh] sm:!max-w-6xl sm:!rounded-2xl p-0 overflow-hidden bg-[#FAF7F2] border border-[#E5DFD5] shadow-2xl flex flex-col text-[#1C2024]"
        data-testid="dressing-room-3d-dialog"
      >
        <DialogTitle className="sr-only">
          {t('dressing_room_3d.title', { defaultValue: '3D Try-On Dressing Room' })}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t('dressing_room_3d.subtitle', { defaultValue: 'Interactive 360° virtual fitting studio' })}
        </DialogDescription>
        {studioContent}
      </DialogContent>
    </Dialog>
  );
}
