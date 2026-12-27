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

const MALE_GLB_URL = '/models/avatar_male_1.glb?v=mblab4';
const FEMALE_GLB_URL = '/models/avatar_female_1.glb?v=mblab4';

export const CANONICAL_MALE_SNAPSHOT_URL = '/models/avatar_male_canonical.png?v=canon_spread_v3';
export const CANONICAL_FEMALE_SNAPSHOT_URL = '/models/avatar_female_canonical.png?v=canon_spread_v3';

// Cache rendered 3D WebGL snapshots (`data:image/png;base64,...`) keyed by avatar signature
// so grids with 40+ Saved Outfit cards can render the 3D avatar instantaneously without
// exceeding the browser's 8-16 active WebGL context limit.
const SNAPSHOT_STORAGE_PREFIX = 'avatar_snap_v15_';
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

export const clamp01 = (v, max = 1.35) => Math.max(0, Math.min(max, Number(v) || 0));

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
 * Dynamic 2D Human Avatar Generator for DressApp.
 * Accepts numeric measurements (cm), gender, and skin tone color.
 * Generates an SVG mannequin silhouette using dynamic cubic Bezier curves (C & S commands).
 * Fixed viewBox (0 0 200 450) ensures dramatic 1-to-1 dynamic morphing when parameters change.
 */
export function getFullAvatarAnatomy({
  height = 170,
  shoulders = 40,
  chest = 90,
  waist = 72,
  hip = 96,
  armLength = 60,
  inseam = 78,
  footLength = 24.5,
  gender = 'female'
} = {}) {
  const numH = Math.max(130, Math.min(215, Number(height) || 170));
  const numSh = Math.max(28, Math.min(58, Number(shoulders) || 40));
  const numCh = Math.max(65, Math.min(138, Number(chest) || 90));
  const numW = Math.max(54, Math.min(128, Number(waist) || 72));
  const numHip = Math.max(68, Math.min(148, Number(hip) || 96));
  const numArm = Math.max(42, Math.min(85, Number(armLength) || 60));
  const numIns = Math.max(52, Math.min(100, Number(inseam) || 78));
  const isMale = isMaleGender(gender);
  const _numFoot = Math.max(19, Math.min(33, Number(footLength) || (isMale ? 27.0 : 24.5)));
  void _numFoot;

  const X0 = 100;
  const viewBoxHeight = 450;
  const totalBodySvgHeight = 360 * (numH / 170.0);
  const yHeadTop = (viewBoxHeight - totalBodySvgHeight) / 2 + 10;
  const yFeet = yHeadTop + totalBodySvgHeight;

  const headHeight = totalBodySvgHeight * 0.130;
  const yChin = yHeadTop + headHeight;
  const neckHeight = totalBodySvgHeight * (isMale ? 0.044 : 0.046);
  const yShoulders = yChin + neckHeight;

  const inseamCalib = isMale ? (0.480 / (82.0 / 178.0)) : (0.4845 / (76.0 / 168.0));
  const inseamSvg = totalBodySvgHeight * (numIns / numH) * inseamCalib;
  const yAnkles = yFeet - totalBodySvgHeight * 0.052;
  const yCrotch = yFeet - inseamSvg;

  const torsoHeight = yCrotch - yShoulders;
  const yChest = yShoulders + torsoHeight * (isMale ? 0.34 : 0.30);
  const yWaist = yShoulders + torsoHeight * (isMale ? 0.55 : 0.51);
  const yHip = yShoulders + torsoHeight * 0.88;
  const yKnees = yCrotch + inseamSvg * 0.44;

  const armCalib = isMale ? (0.381 / (64.0 / 178.0)) : (0.399 / (58.0 / 168.0));
  const armSvg = totalBodySvgHeight * (numArm / numH) * armCalib;
  const yElbow = yShoulders + armSvg * 0.475;
  const yWrist = yShoulders + armSvg * 0.81;
  const yHandTip = yShoulders + armSvg;

  const morph = computeMorphInfluences({
    height: numH,
    shoulders: numSh,
    chest: numCh,
    waist: numW,
    hip: numHip,
    armLength: numArm,
    inseam: numIns,
    isMale,
  });

  const DIVISOR = 2.65;
  const wShoulders = isMale ? (numSh * 1.00) : (numSh * 0.99);
  // Calibrated directly against ANSUR II (N=6,068) measured chestbreadth & hipbreadth
  const wChest = isMale
    ? Math.max(18.0, 0.1624 * numCh - 0.0057 * numW + 12.2882)
    : Math.max(16.0, 0.1619 * numCh + 0.0122 * numW + 10.5522);
  const wWaist = isMale
    ? Math.max(17.0, (numW / DIVISOR) * 0.985)
    : Math.max(15.0, (numW / DIVISOR) * 0.99);
  const wHip = isMale
    ? Math.max(20.0, 0.2949 * numHip - 0.0011 * numW + 4.6120)
    : Math.max(20.0, 0.3485 * numHip - 0.0164 * numW + 1.2047);
  const shScale = numSh / (isMale ? 44.0 : 38.0);
  const wNeck = (isMale ? 12.5 : 10.2) * Math.max(0.85, Math.min(1.22, shScale));

  const wOuterKnee = isMale
    ? (41.60 + 1.30 * morph.heavy - 1.25 * morph.thin + 1.20 * morph.hips_wide)
    : (40.81 + 1.00 * morph.heavy - 1.74 * morph.thin + 2.54 * morph.hips_wide - 1.59 * morph.hips_narrow);
  const wInnerKnee = isMale ? 15.8 : 16.5;
  const wOuterAnkle = isMale
    ? (38.20 + 0.42 * morph.heavy + 0.50 * morph.hips_wide)
    : (41.80 + 2.55 * morph.hips_wide - 1.59 * morph.hips_narrow);
  const wInnerAnkle = isMale ? 22.2 : 28.2;

  const wFootTip = isMale
    ? (42.50 + 0.35 * morph.heavy + 0.50 * morph.hips_wide)
    : (45.80 + 2.50 * morph.hips_wide - 1.55 * morph.hips_narrow);
  const wFootHeel = isMale ? 20.0 : 26.2;

  const wElbowOut = wShoulders + (isMale ? 13.4 : 11.6) + 2.5 * morph.heavy;
  const wElbowIn = wShoulders - (isMale ? 7.8 : 7.4);
  const wWristOut = wShoulders + (isMale ? 17.2 : 18.4) + 2.0 * morph.heavy;
  const wWristIn = wShoulders + (isMale ? 6.2 : 9.6);

  const shoulderYPercent = (yShoulders / viewBoxHeight) * 100;
  const shoulderWidthPercent = ((wShoulders * 4) / viewBoxHeight) * 100;

  return {
    X0,
    viewBoxHeight,
    isMale,
    yHeadTop,
    yChin,
    yShoulders,
    yChest,
    yWaist,
    yHip,
    yCrotch,
    yKnees,
    yAnkles,
    yFeet,
    yElbow,
    yWrist,
    yHandTip,
    wNeck,
    wShoulders,
    wChest,
    wWaist,
    wHip,
    wOuterKnee,
    wInnerKnee,
    wOuterAnkle,
    wInnerAnkle,
    wFootTip,
    wFootHeel,
    wElbowOut,
    wElbowIn,
    wWristOut,
    wWristIn,
    shoulderYPercent,
    shoulderWidthPercent
  };
}

export function getDefaultAvatarAnatomy(sex = 'female') {
  const isMale = isMaleGender(sex);
  if (isMale) {
    return getFullAvatarAnatomy({
      height: 178,
      shoulders: 44,
      chest: 98,
      waist: 82,
      hip: 96,
      armLength: 64,
      inseam: 82,
      footLength: 27.0,
      gender: 'male'
    });
  }
  return getFullAvatarAnatomy({
    height: 168,
    shoulders: 38,
    chest: 88,
    waist: 68,
    hip: 94,
    armLength: 58,
    inseam: 76,
    footLength: 24.5,
    gender: 'female'
  });
}

/**
 * Maps any coordinate `(x0, y0)` from the Default Avatar's `200 x 450` SVG viewBox
 * into the Live Resized Avatar's `200 x 450` SVG viewBox using piecewise-linear
 * anatomical interpolation across 9 body zones (Neck, Shoulders, Chest, Waist,
 * Hips, Crotch, Knees, Ankles, Feet).
 */
export function warpDefaultAvatarPoint(x0, y0, defaultAnatomy, liveAnatomy) {
  if (!defaultAnatomy || !liveAnatomy) {
    return { x: x0, y: y0, scaleX: 1, scaleY: 1 };
  }

  const Y0 = [
    0,
    defaultAnatomy.yChin,
    defaultAnatomy.yShoulders,
    defaultAnatomy.yChest,
    defaultAnatomy.yWaist,
    defaultAnatomy.yHip,
    defaultAnatomy.yCrotch,
    defaultAnatomy.yKnees,
    defaultAnatomy.yAnkles,
    defaultAnatomy.yFeet,
    450
  ];
  const YL = [
    0,
    liveAnatomy.yChin,
    liveAnatomy.yShoulders,
    liveAnatomy.yChest,
    liveAnatomy.yWaist,
    liveAnatomy.yHip,
    liveAnatomy.yCrotch,
    liveAnatomy.yKnees,
    liveAnatomy.yAnkles,
    liveAnatomy.yFeet,
    450
  ];

  const W0 = [
    defaultAnatomy.wNeck,
    defaultAnatomy.wNeck,
    defaultAnatomy.wShoulders,
    defaultAnatomy.wChest,
    defaultAnatomy.wWaist,
    defaultAnatomy.wHip,
    defaultAnatomy.wHip,
    defaultAnatomy.wOuterKnee,
    defaultAnatomy.wOuterAnkle,
    defaultAnatomy.wFootTip,
    defaultAnatomy.wFootTip
  ];
  const WL = [
    liveAnatomy.wNeck,
    liveAnatomy.wNeck,
    liveAnatomy.wShoulders,
    liveAnatomy.wChest,
    liveAnatomy.wWaist,
    liveAnatomy.wHip,
    liveAnatomy.wHip,
    liveAnatomy.wOuterKnee,
    liveAnatomy.wOuterAnkle,
    liveAnatomy.wFootTip,
    liveAnatomy.wFootTip
  ];

  const clampedY = Math.max(0, Math.min(450, Number(y0) || 0));
  let seg = 0;
  for (let i = 0; i < Y0.length - 1; i++) {
    if (clampedY >= Y0[i] && clampedY <= Y0[i + 1]) {
      seg = i;
      break;
    }
  }

  const span0 = Math.max(0.001, Y0[seg + 1] - Y0[seg]);
  const spanL = YL[seg + 1] - YL[seg];
  const t = Math.max(0, Math.min(1, (clampedY - Y0[seg]) / span0));

  const yLive = YL[seg] + t * spanL;
  const scaleY = spanL / span0;

  const r0 = WL[seg] / Math.max(1, W0[seg]);
  const r1 = WL[seg + 1] / Math.max(1, W0[seg + 1]);
  const scaleX = Math.max(0.68, Math.min(1.48, r0 + t * (r1 - r0)));

  const center0 = Number.isFinite(defaultAnatomy.X0) ? defaultAnatomy.X0 : 100;
  const centerLive =
    typeof liveAnatomy.centerXAtY === 'function'
      ? liveAnatomy.centerXAtY(yLive)
      : Number.isFinite(liveAnatomy.X0)
      ? liveAnatomy.X0
      : 100;
  const xLive = centerLive + (Number(x0) - center0) * scaleX;
  return { x: xLive, y: yLive, scaleX, scaleY, centerX: centerLive };
}

export function getAvatarGeometry({
  height = 170,
  shoulders = 40,
  gender = 'female'
} = {}) {
  const full = getFullAvatarAnatomy({ height, shoulders, gender });
  return {
    yShoulders: full.yShoulders,
    wShoulders: full.wShoulders,
    shoulderYPercent: full.shoulderYPercent,
    shoulderWidthPercent: full.shoulderWidthPercent,
    isMale: full.isMale
  };
}

export function getDefaultAvatarHair(sex = 'female') {
  const isMale = isMaleGender(sex);
  if (isMale) {
    return {
      length: 'short',
      type: 'straight',
      color: 'Dark Brown',
      style: 'Short Fashionable',
    };
  }
  return {
    length: 'medium',
    type: 'straight',
    color: 'Brunette',
    style: 'Karre',
  };
}

export function resolveHairProperties(hair = {}, isMale = false) {
  const rawLength = String(hair?.length || '').trim().toLowerCase();
  const rawType = String(hair?.type || '').trim().toLowerCase();
  const rawStyle = String(hair?.style || '').trim().toLowerCase();
  const rawColor = String(hair?.color || '').trim();
  const colorLower = rawColor.toLowerCase();

  // 1. Resolve Hair Color (Hex or multilingual color name)
  let color = isMale ? '#181412' : '#3B2316';
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(rawColor)) {
    color = rawColor;
  } else if (colorLower) {
    const COLOR_RULES = [
      [['jet black', 'raven', 'ebony', 'black', 'שחור', 'أسود', 'negro', 'noir', 'schwarz', 'nero', 'черный', 'чёрный', '黒', '黑'], '#110E0D'],
      [['brunette'], '#3B2316'],
      [['dark brown', 'espresso', 'חום כהה', 'بني غامق', 'castaño oscuro', 'brun foncé', 'dunkelbraun', 'темно-коричневый', 'тёмно-коричневый', '深棕', 'ダークブラウン'], isMale ? '#181412' : '#28160E'],
      [['light brown', 'caramel', 'honey', 'dirty blonde', 'bronde', 'שטני', 'חום בהיר', 'קרמל', 'דבש', 'בني فاتح', 'castaño claro', 'châtain clair', 'hellbraun', 'светло-коричневый', '浅棕'], '#7A5230'],
      [['chestnut', 'chocolate', 'mahogany', 'ערמוני', 'שוקולד', 'מהגוני', 'châtain', 'kastanienbraun', 'каштановый'], '#4E2716'],
      [['brown', 'חום', 'بني', 'castaño', 'marron', 'brun', 'braun', 'bruno', 'коричневый', 'шатен', 'ブラウン', '茶', '棕'], '#3B2316'],
      [['platinum', 'icy blonde', 'silver blonde', 'פלטינה', 'בלונד פלטינה', 'platine', 'platino', 'платиновый'], '#E8DFCE'],
      [['ash blonde', 'בלונד אפרפר', 'cendré', 'пепельный'], '#C8B99E'],
      [['strawberry', 'rose gold', 'בלונד תות'], '#C98A5B'],
      [['blonde', 'blond', 'golden', 'yellow', 'בלונד', 'בלונדיני', 'זהוב', 'أشقر', 'rubio', 'biondo', 'блонд', 'блондин', 'ブロンド', '金'], '#D4AF6A'],
      [['ginger', 'copper', 'orange', 'carrot', 'ג\'ינג\'י', 'גינגי', 'נחושת', 'כתום', 'roux', 'pelirrojo', 'рыжий', 'медパ', 'медный'], '#A84620'],
      [['auburn', 'burgundy', 'wine', 'crimson', 'red', 'אדום', 'בורדו', 'أحمر', 'rojo', 'rouge', 'rot', 'rosso', 'красный', '赤', '红'], '#6E1E1A'],
      [['white', 'snow', 'לבן', 'أبيض', 'blanco', 'blanc', 'weiß', 'bianco', 'белый', '白'], '#E5E7EB'],
      [['silver', 'gray', 'grey', 'salt', 'אפור', 'כסף', 'שיבה', 'رمادي', 'فضي', 'gris', 'grau', 'grigio', 'седой', 'серый', '銀', '灰'], '#9499A1'],
      [['pink', 'rose', 'magenta', 'ורוד', 'وردي', 'rosa'], '#D66B92'],
      [['blue', 'navy', 'teal', 'turquoise', 'כחול', 'أزرق', 'azul', 'bleu', 'blau'], '#28558A'],
      [['purple', 'violet', 'lavender', 'plum', 'סגול', 'بنفسجي', 'morado', 'violet'], '#5E3A78'],
      [['green', 'emerald', 'ירוק', 'أخضر', 'verde', 'vert', 'grün'], '#245C46'],
    ];
    for (const [keywords, hex] of COLOR_RULES) {
      if (keywords.some((kw) => colorLower.includes(kw))) {
        color = hex;
        break;
      }
    }
  }

  // 2. Resolve Material Roughness & Metalness (from hair.type and hair.style)
  let roughness = isMale ? 0.48 : 0.38;
  let metalness = 0.04;
  if (/sleek|flat|glass|חלק מאוד|lisse/.test(rawStyle)) {
    roughness = 0.28;
    metalness = 0.06;
  } else if (rawType === 'wavy' || /wavy|wave|beach|גלי|ondul/.test(rawStyle)) {
    roughness = 0.40;
    metalness = 0.04;
  } else if (rawType === 'curly' || /curly|curl|ringlet|perm|מתולתל|תלתל|boucl|rizad|lockig/.test(rawStyle)) {
    roughness = 0.50;
    metalness = 0.03;
  } else if (rawType === 'coily' || /coily|coil|afro|kinky|twist|אפרו|crépu/.test(rawStyle)) {
    roughness = 0.66;
    metalness = 0.02;
  }

  // 3. Resolve 3D Hair Morph Target Weights (`hair_short`, `hair_long`, `hair_wavy`, `hair_curly`, `hair_coily`, `hair_updo`, `hair_volume`)
  const morphs = {
    hair_short: 0,
    hair_long: 0,
    hair_wavy: 0,
    hair_curly: 0,
    hair_coily: 0,
    hair_updo: 0,
    hair_volume: 0,
  };

  // Length mapping
  if (isMale) {
    // Male Basis is already a short fashionable haircut
    if (rawLength === 'short') {
      if (/buzz|crew|fade|military|skin|קצוץ|מארינס|דירוג|גלח|rasé|rapado/.test(rawStyle)) {
        morphs.hair_short = /buzz|קצוץ|גלח/.test(rawStyle) ? 1.15 : 1.0;
      }
    } else if (rawLength === 'medium') {
      morphs.hair_long = 0.55;
      morphs.hair_volume = 0.30;
    } else if (rawLength === 'long') {
      morphs.hair_long = 1.0;
      morphs.hair_volume = 0.35;
    }
  } else {
    // Female Basis is a medium chin-length Carré / Bob
    if (rawLength === 'short') {
      morphs.hair_short = 1.0;
    } else if (rawLength === 'long') {
      morphs.hair_long = 1.0;
    } else if (rawLength === 'medium') {
      morphs.hair_short = 0;
      morphs.hair_long = 0;
    }
  }

  // Style-based length overrides
  if (isMale) {
    if (/buzz|crew|fade|military|skin|קצוץ|מארינס|דירוג|גלח|rasé|rapado/.test(rawStyle)) {
      morphs.hair_short = Math.max(morphs.hair_short, /buzz|קצוץ|גלח/.test(rawStyle) ? 1.15 : 1.0);
      morphs.hair_long = 0;
    } else if (/long|flowing|surfer|shoulder|ארוך|גולש/.test(rawStyle) && !rawLength) {
      morphs.hair_long = 1.0;
      morphs.hair_short = 0;
    }
  } else {
    if (/pixie|buzz|crew|crop|boyish|קצוץ|קצר|פיקסי|מארינס|garçonne|rapado/.test(rawStyle)) {
      morphs.hair_short = Math.max(morphs.hair_short, /buzz|קצוץ|גלח/.test(rawStyle) ? 1.15 : 1.0);
      morphs.hair_long = 0;
    } else if (/karre|carré|carre|bob|קארה|בוב/.test(rawStyle)) {
      if (!rawLength) {
        morphs.hair_short = 0;
        morphs.hair_long = 0;
      }
      if (/long bob|lob|קארה ארוך/.test(rawStyle)) {
        morphs.hair_long = Math.max(morphs.hair_long, 0.45);
      }
    } else if (/long|flowing|waist|mermaid|shoulder|ארוך|גולש/.test(rawStyle) && !rawLength) {
      morphs.hair_long = 1.0;
      morphs.hair_short = 0;
    }
  }

  // Type & Style texture mapping
  if (rawType === 'wavy' || (!rawType && /wavy|wave|beach|גלי|ondul/.test(rawStyle))) {
    morphs.hair_wavy = 1.0;
  } else if (rawType === 'curly' || (!rawType && /curly|curl|ringlet|perm|מתולתל|תלתל|boucl|rizad/.test(rawStyle))) {
    morphs.hair_curly = 1.0;
  } else if (rawType === 'coily' || (!rawType && /coily|coil|afro|kinky|twist|אפרו|crépu/.test(rawStyle))) {
    morphs.hair_coily = 1.0;
  }

  // Style-specific structural shapes (Updo / Bun / Ponytail / Braid & Layered / Blowout / Pompadour Volume)
  const isPonytailStyle =
    /ponytail|pony|קוקו|coleta|queue[\s-]de[\s-]cheval|pferdeschwanz|coda di cavallo|paardenstaart|rabo de cavalo|хвост|马尾|ポニーテール|पोनीटेल|ذيل حصان/.test(rawStyle);
  const isBraidStyle =
    /braid|plait|צמה|trenza|tresse|flecht|treccia|vlecht|trança|коса|辫|編み込み|चोटी|ضفيرة/.test(rawStyle);
  const isBunStyle =
    /bun|updo|chignon|topknot|tied|גולגול|אסוף|moño|كعكة|пучок|お団子|发髻/.test(rawStyle);

  if (isPonytailStyle || isBraidStyle || isBunStyle) {
    morphs.hair_updo = 1.0;
    morphs.hair_long = 0;
  }
  if (/layer|volume|voluminous|blowout|pompadour|quiff|bouffant|שכבות|מדורג|נפח|פומפדור|בלורית|פן|dégradé|capas/.test(rawStyle)) {
    morphs.hair_volume = Math.max(morphs.hair_volume, 0.85);
  }

  let lengthBucket = 'medium';
  if (rawLength === 'short' || /short|קצר|corto|court|kurz|cort|短|ショート/.test(rawLength)) {
    lengthBucket = 'short';
  } else if (rawLength === 'long' || /long|ארוך|largo|lang|lungo|длин|长|ロング/.test(rawLength)) {
    lengthBucket = 'long';
  } else if (morphs.hair_short > 0.5) {
    lengthBucket = 'short';
  } else if (morphs.hair_long >= 0.9 || /long|flowing|waist|mermaid|ארוך|גולש/.test(rawStyle)) {
    lengthBucket = 'long';
  }

  let textureType = 'straight';
  if (morphs.hair_coily > 0) textureType = 'coily';
  else if (morphs.hair_curly > 0) textureType = 'curly';
  else if (morphs.hair_wavy > 0) textureType = 'wavy';

  let styleAddon = 'none';
  if (isPonytailStyle) {
    styleAddon = 'ponytail';
  } else if (isBraidStyle) {
    styleAddon = 'braid';
  } else if (isBunStyle) {
    styleAddon = 'bun';
  } else if (isMale && lengthBucket === 'long') {
    // Male GLB's `hair_long` morph only extends ~3.6 cm; attach a flowing back drape
    styleAddon = 'long_back';
  }

  return {
    color,
    roughness,
    metalness,
    morphs,
    styleAddon,
    lengthBucket,
    textureType,
  };
}

export function computeMorphInfluences({
  height,
  shoulders,
  chest,
  waist,
  hip,
  armLength,
  inseam,
  isMale,
  shapeParams = {},
  hair = {},
}) {
  const baseH = isMale ? 178 : 168;
  const baseSh = isMale ? 44 : 38;
  const baseCh = isMale ? 98 : 88;
  const baseW = isMale ? 82 : 68;
  const baseHip = isMale ? 96 : 94;
  const baseArm = isMale ? 64 : 58;
  const baseIns = isMale ? 82 : 76;

  const clamp01 = (v, max = 1.35) => Math.max(0, Math.min(max, Number(v) || 0));
  const hasNum = (v) => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0;

  const hasH = hasNum(height);
  const hasSh = hasNum(shoulders);
  const hasCh = hasNum(chest);
  const hasW = hasNum(waist);
  const hasHip = hasNum(hip);
  const hasArm = hasNum(armLength);
  const hasIns = hasNum(inseam);

  const dH = hasH ? Number(height) - baseH : 0;
  const dSh = hasSh ? Number(shoulders) - baseSh : 0;
  const dCh = hasCh ? Number(chest) - baseCh : 0;
  const dW = hasW ? Number(waist) - baseW : 0;
  const dHip = hasHip ? Number(hip) - baseHip : 0;
  const dArm = hasArm ? Number(armLength) - baseArm : 0;
  const dIns = hasIns ? Number(inseam) - baseIns : 0;

  // Aggregate overall mass deviation from whichever girth measurements are provided
  const girthTerms = [];
  if (hasCh) girthTerms.push(dCh / 24);
  if (hasW) girthTerms.push(dW / 22);
  if (hasHip) girthTerms.push(dHip / 24);
  const hasGirth = girthTerms.length > 0;
  const massDelta = hasGirth ? girthTerms.reduce((a, b) => a + b, 0) / girthTerms.length : 0;
  const hairProps = resolveHairProperties(hair, isMale);

  // Explicit body measurements take strict precedence over stale `shapeParams` so editing
  // measurements never mixes with old opposing morph weights (e.g. tall + short together).
  return {
    tall: clamp01(hasH ? (dH > 0 ? dH / 32 : 0) : (shapeParams.tall || 0)),
    short: clamp01(hasH ? (dH < 0 ? -dH / 32 : 0) : (shapeParams.short || 0)),
    heavy: clamp01(hasGirth ? (massDelta > 0 ? massDelta * 0.85 : 0) : (shapeParams.heavy || 0)),
    thin: clamp01(hasGirth ? (massDelta < 0 ? -massDelta * 0.85 : 0) : (shapeParams.thin || 0)),
    busty: clamp01(hasCh ? (dCh > 0 ? dCh / 22 : 0) : (shapeParams.busty || 0)),
    waist_thick: clamp01(hasW ? (dW > 0 ? dW / 24 : 0) : (shapeParams.waist_thick || 0)),
    waist_thin: clamp01(hasW ? (dW < 0 ? -dW / 18 : 0) : (shapeParams.waist_thin || 0)),
    hips_wide: clamp01(hasHip ? (dHip > 0 ? dHip / 24 : 0) : (shapeParams.hips_wide || 0)),
    hips_narrow: clamp01(hasHip ? (dHip < 0 ? -dHip / 20 : 0) : (shapeParams.hips_narrow || 0)),
    shoulders_wide: clamp01(hasSh ? (dSh > 0 ? dSh / 10 : 0) : (shapeParams.shoulders_wide || 0)),
    shoulders_narrow: clamp01(hasSh ? (dSh < 0 ? -dSh / 10 : 0) : (shapeParams.shoulders_narrow || 0)),
    arms_long: clamp01(hasArm ? (dArm > 0 ? dArm / 14 : 0) : (shapeParams.arms_long || 0)),
    arms_short: clamp01(hasArm ? (dArm < 0 ? -dArm / 14 : 0) : (shapeParams.arms_short || 0)),
    legs_long: clamp01(hasIns ? (dIns > 0 ? dIns / 16 : 0) : (shapeParams.legs_long || 0)),
    legs_short: clamp01(hasIns ? (dIns < 0 ? -dIns / 16 : 0) : (shapeParams.legs_short || 0)),
    ...hairProps.morphs,
  };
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

  useFrame(() => {
    syncCamera();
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
        attachModernUnderwearShader(mat, { isMale });
        mat.needsUpdate = true;
      } else if (matName.includes('nails')) {
        mat.color.copy(nailColor);
        mat.roughness = 0.35;
        mat.metalness = 0.05;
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
        attachModernUnderwearShader(mat, { isMale });
        mat.needsUpdate = true;
      } else if (matName.includes('cornea')) {
        mat.transparent = true;
        mat.opacity = 0.18;
        mat.roughness = 0.05;
        mat.depthWrite = false;
        if ('transmission' in mat) mat.transmission = 0;
        if ('thickness' in mat) mat.thickness = 0;
        mat.needsUpdate = true;
      } else if (matName.includes('iris')) {
        mat.color.set('#4A6B82');
        mat.roughness = 0.15;
        mat.needsUpdate = true;
      } else if (matName.includes('pupil')) {
        mat.color.set('#090A0F');
        mat.roughness = 0.1;
        mat.needsUpdate = true;
      } else if (matName.includes('human_eyes')) {
        mat.color.set('#F8FAFC');
        mat.roughness = 0.15;
        mat.needsUpdate = true;
      } else if (matName.includes('eyelash')) {
        mat.color.set('#1E1B18');
        mat.transparent = true;
        mat.opacity = 0.85;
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
        mat.needsUpdate = true;
      } else if (matName.includes('teeth')) {
        mat.color.set('#F8F5F0');
        mat.roughness = 0.2;
        mat.needsUpdate = true;
      } else if (matName.includes('tongue')) {
        mat.color.set('#B85D65');
        mat.roughness = 0.5;
        mat.needsUpdate = true;
      }
    });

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
  rotationY = 0,
  onFrameReady,
}) {
  const modelUrl = isMale ? MALE_GLB_URL : FEMALE_GLB_URL;
  const { scene } = useGLTF(modelUrl);
  const { gl, scene: threeScene, camera } = useThree();
  const groupRef = useRef(null);
  const frameReadyNotifiedRef = useRef(false);

  const clonedScene = useMemo(() => {
    if (!scene) return null;
    if (isMale) {
      normalizeMaleAvatarScene(scene, true);
    }
    const clone = scene.clone(true);
    clone.traverse((node) => {
      if (node.isMesh && node.material) {
        if (Array.isArray(node.material)) {
          node.material = node.material.map((m) => (m ? m.clone() : m));
        } else {
          node.material = node.material.clone();
        }
      }
    });

    // Synchronously apply appearance on clone so frame 0 is never unstyled
    applyAvatarAppearance(clone, {
      skinColor,
      hairProps,
      isMale,
      morphInfluences,
    });

    return clone;
  }, [scene, skinColor, hairProps, isMale, morphInfluences]);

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

  // Update skin tone, hair properties, anatomical materials, morph target influences, and capture snapshot
  useEffect(() => {
    if (!clonedScene) return;

    applyAvatarAppearance(clonedScene, {
      skinColor,
      hairProps,
      isMale,
      morphInfluences,
    });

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

    if (gl && threeScene && camera && isCanvasFrameRendered(gl) && !frameReadyNotifiedRef.current) {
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
  useEffect(() => {
    frameCountRef.current = 0;
  }, [signature]);

  useFrame(() => {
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
    if (!frameReadyNotifiedRef.current && isCanvasFrameRendered(gl)) {
      frameReadyNotifiedRef.current = true;
      onFrameReady?.();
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
    const { anchor, scale } = computeHairAddonTransform(null, isMale, morphInfluences);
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
      rotation={[0, rotationY, 0]}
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
    return `v10_prop_${isMale ? 'M' : 'F'}_${activeSkinColor}_${hairProps.color}_${hairProps.roughness}_${hairProps.styleAddon || 'none'}_${hairProps.lengthBucket || 'medium'}_${hairProps.textureType || 'straight'}_${Number(height) || 170}_${morphKey}`;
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

  const [avatarRotationY, setAvatarRotationY] = useState(0);
  const isDraggingRef = useRef(false);
  const startXRef = useRef(0);
  const startRotRef = useRef(0);

  const handleAvatarPointerDown = useCallback((e) => {
    if (!interactive) return;
    isDraggingRef.current = true;
    startXRef.current = e.clientX ?? 0;
    startRotRef.current = avatarRotationY;
    if (e.currentTarget?.setPointerCapture && e.pointerId !== undefined) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
    }
  }, [interactive, avatarRotationY]);

  const handleAvatarPointerMove = useCallback((e) => {
    if (!interactive || !isDraggingRef.current) return;
    const clientX = e.clientX ?? 0;
    const deltaX = clientX - startXRef.current;
    // Map ~220px horizontal drag across avatar card to 360° (2*PI) rotation
    const newRot = startRotRef.current + (deltaX / 220) * Math.PI * 2;
    setAvatarRotationY(newRot);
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
    startRotRef.current = avatarRotationY;
  }, [interactive, avatarRotationY]);

  const handleTouchMove = useCallback((e) => {
    if (!interactive || !isDraggingRef.current || !e.touches || !e.touches[0]) return;
    const clientX = e.touches[0].clientX;
    const deltaX = clientX - startXRef.current;
    const newRot = startRotRef.current + (deltaX / 220) * Math.PI * 2;
    setAvatarRotationY(newRot);
  }, [interactive]);

  const handleTouchEnd = useCallback(() => {
    if (!interactive) return;
    isDraggingRef.current = false;
  }, [interactive]);

  const handleResetRotation = useCallback((e) => {
    e?.stopPropagation?.();
    setAvatarRotationY(0);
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
            dpr={[1, typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1]}
            camera={{
              manual: true,
              left: -100,
              right: 100,
              top: 225,
              bottom: -225,
              near: 0.1,
              far: 1000,
              position: [0, 0, 300],
              zoom: 1,
            }}
            gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true }}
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
                  rotationY={avatarRotationY}
                  onFrameReady={handleFrameReady}
                />
              </Suspense>
            </Avatar3DErrorBoundary>
          </Canvas>
        </div>
      )}

      {/* Floating Reset Rotation Button when interactive and rotated */}
      {interactive && Math.abs(avatarRotationY) > 0.05 && (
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
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-[3] gap-2 bg-black/5 dark:bg-white/5 backdrop-blur-[1px]">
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
