import * as THREE from 'three';
import { hasUnicodeTerm } from './unicodeMatch.js';
import {
  RE_HAT_TRAPPER,
  RE_HAT_LEGIONNAIRE,
  RE_HAT_HIKING_WIDE_BRIM,
  RE_HAT_FASCINATOR,
  RE_HAT_PILLBOX,
  RE_HAT_CLOCHE,
  RE_HAT_BOATER,
  RE_HAT_SUN_FLOPPY,
  RE_HAT_VISOR,
  RE_HAT_BUCKET,
  RE_HAT_NEWSBOY,
  RE_HAT_FLAT_CAP,
  RE_HAT_CAP_EXPLICIT,
  RE_HAT_CAP,
  RE_HAT_BEANIE,
  RE_HAT_BERET,
  RE_HAT_COWBOY,
  RE_HAT_HEADBAND,
  RE_HAT_BANDANA,
  RE_HAT_HIJAB,
  RE_HAT_HEADSCARF,
  RE_HAT_BRIMMED,
} from './garmentLengthProfile.js';

/**
 * Photo-silhouette 3D headwear builder extracted from garmentBuilder3D.js (ADR-0043).
 * Acyclic leaf module: anatomical helpers are injected via `deps` from garmentBuilder3D.js.
 */
// ─── Photo-Silhouette 3D Hat / Headwear Builder ───

/**
 * Generates an anatomically fitted 3D hat or headscarf mesh tailored to avatar skull
 * & brow coordinates (`avatar_female_1.glb` & `avatar_male_1.glb`) with `deformWeight = 0.0`.
 * Supports baseball/flat caps (with front curved visor), fedoras/sun hats/bucket/cowboy hats
 * (with 360-degree shaped brims & pinched crowns), knit beanies/kippahs (with ribbed cuff),
 * berets (tilted disk crown), and headscarves/turbans/hijabs.
 *
 * @param {object} [options]
 * @param {object} deps Required helpers injected from `garmentBuilder3D.js`:
 *   `defaultGetTorsoSlice`, `sampleAnatomicalNeckRing`, `clamp`, `smoothstep`,
 *   `sampleOpaqueUSpan`, `clampHeadwearVerticesToRaisedHood`.
 */
export function buildRealisticHeadwearGeometry({
  isMale = false,
  layerOffset = 0.012,
  garmentText = '',
  garment = null,
  shellMask = null,
  aspect = 1.0,
  headwearLayout = null,
  bandanaStyle = null,
  hasHoodOn = false,
} = {}, deps = {}) {
  const {
    defaultGetTorsoSlice,
    sampleAnatomicalNeckRing,
    clamp,
    smoothstep,
    sampleOpaqueUSpan,
    clampHeadwearVerticesToRaisedHood,
  } = deps;
  if (
    typeof defaultGetTorsoSlice !== 'function' ||
    typeof sampleAnatomicalNeckRing !== 'function' ||
    typeof clamp !== 'function' ||
    typeof smoothstep !== 'function' ||
    typeof sampleOpaqueUSpan !== 'function' ||
    typeof clampHeadwearVerticesToRaisedHood !== 'function'
  ) {
    throw new TypeError('buildRealisticHeadwearGeometry requires all anatomical/math deps from garmentBuilder3D.js');
  }
  const geo = new THREE.BufferGeometry();
  const identityText = `${garmentText} ${garment?.title || ''} ${garment?.name || ''} ${garment?.sub_category || ''} ${garment?.item_type || ''}`.toLowerCase();
  const fullText = `${identityText} ${garment?.caption || ''}`.toLowerCase();

  // Infer hat brim flare, crown height-to-width ratio & overhead crown-to-visor UV seam from photo cutout
  let maskBrimRatio = 1.0;
  let maskCrownHWRatio = null;
  let hasMeasuredMask = false;
  let vCapSeam = 0.28;
  if (Array.isArray(shellMask?.runsByRow) && shellMask.runsByRow.length >= 6) {
    const runs = shellMask.runsByRow;
    const nx = Math.max(1, shellMask.nx || 40);
    let jTop = 0;
    while (jTop < runs.length && !runs[jTop]?.length) jTop++;
    let jBot = runs.length - 1;
    while (jBot >= 0 && !runs[jBot]?.length) jBot--;
    const h = jBot - jTop;
    if (h >= 5) {
      hasMeasuredMask = true;
      const spanAt = (j) => {
        const rs = runs[j] || [];
        return rs.length ? Math.max(...rs.map((r) => r[1])) - Math.min(...rs.map((r) => r[0])) : 0;
      };
      const midW = spanAt(jTop + Math.floor(h * 0.40));
      let botW = spanAt(jTop + Math.floor(h * 0.84));
      for (let j = jTop + Math.floor(h * 0.65); j <= jTop + Math.floor(h * 0.92); j++) {
        botW = Math.max(botW, spanAt(j));
      }
      if (midW > 0) maskBrimRatio = clamp(botW / midW, 0.72, 3.2);

      // Estimate crown H/W relative to image aspect (aspect = W / H)
      const crownFracH = Math.max(0.18, maskBrimRatio > 1.24 ? (0.58 * h) / runs.length : h / runs.length);
      const crownFracW = Math.max(0.08, midW / nx);
      const safeAspect = Number.isFinite(aspect) && aspect > 0.25 ? aspect : 1.0;
      maskCrownHWRatio = clamp((crownFracH / crownFracW) / safeAspect, 0.28, 2.0);

      // Overhead cap cutouts narrow cleanly along the lower visor bill -> lift crown UV root
      let peakW = 0;
      let peakJ = jTop + Math.floor(h * 0.42);
      for (let j = jTop + Math.floor(h * 0.30); j <= jTop + Math.floor(h * 0.65); j++) {
        const wj = spanAt(j);
        if (wj > peakW) {
          peakW = wj;
          peakJ = j;
        }
      }
      if (peakW > 0 && aspect < 1.15 && botW < peakW * 0.86) {
        let seamJ = peakJ;
        for (let j = peakJ; j <= jTop + Math.floor(h * 0.66); j++) {
          if (spanAt(j) >= peakW * 0.90) seamJ = j;
        }
        vCapSeam = clamp(1 - (seamJ - jTop) / h, 0.32, 0.48);
      }
    }
  }

  // Detect side-profile hanging neck-cape silhouettes (e.g. Legionnaire / Sahara caps shot sideways)
  // even when title/caption is sparse or generic.
  let hasAsymmetricNeckCapeMask = false;
  if (Array.isArray(shellMask?.runsByRow) && shellMask.runsByRow.length >= 6) {
    const [uC0, uC1] = sampleOpaqueUSpan(shellMask, 0.74, 'full');
    const [uM0, uM1] = sampleOpaqueUSpan(shellMask, 0.54, 'full');
    const cCenter = (uC0 + uC1) * 0.5;
    const midSpan = uM1 - uM0;
    for (const vTail of [0.22, 0.14]) {
      const [uB0, uB1] = sampleOpaqueUSpan(shellMask, vTail, 'full');
      const bCenter = (uB0 + uB1) * 0.5;
      const botSpan = uB1 - uB0;
      const visorLeftProtrude = (uC0 - uM0 > 0.07) && (uB0 > uM0 + 0.12) && (bCenter > cCenter - 0.04);
      const visorRightProtrude = (uM1 - uC1 > 0.07) && (uB1 < uM1 - 0.12) && (bCenter < cCenter + 0.04);
      if (aspect <= 1.22 && midSpan > 0.45 && botSpan > 0.16 && botSpan < midSpan * 0.80 && (visorLeftProtrude || visorRightProtrude)) {
        hasAsymmetricNeckCapeMask = true;
        break;
      }
    }
  }

  // Classify identity fields (title/name/sub_category/item_type) before caption so AI captions
  // describing non-baseball hats ("curved visor", "cap-like crown") never override distinct hat archetypes.
  // However, an explicit neck-flap/legionnaire caption or silhouette ALWAYS promotes generic sun/classic
  // hats (fedora/baseball_cap) so neck capes are never lost as fedoras.
  const classifyHatText = (txt) => {
    if (!txt || !txt.trim()) return null;
    if (hasUnicodeTerm(txt, RE_HAT_HIJAB)) return 'hijab';
    if (hasUnicodeTerm(txt, RE_HAT_HEADBAND)) return 'headband';
    if (hasUnicodeTerm(txt, RE_HAT_BANDANA)) return 'bandana';
    if (hasUnicodeTerm(txt, RE_HAT_HEADSCARF)) return 'headscarf';
    if (hasUnicodeTerm(txt, RE_HAT_BERET)) return 'beret';
    if (hasUnicodeTerm(txt, RE_HAT_FASCINATOR)) return 'fascinator';
    if (hasUnicodeTerm(txt, RE_HAT_PILLBOX)) return 'pillbox';
    if (hasUnicodeTerm(txt, RE_HAT_CLOCHE)) return 'cloche';
    if (hasUnicodeTerm(txt, RE_HAT_BOATER)) return 'boater';
    if (/(?:^|[^\p{L}\p{N}])(?:fedora|trilby|panama|bowler|derby)(?=$|[^\p{L}\p{N}])|פדורה|מגבעת|באולר|فيدورا|федора|フェドラ|페도라/iu.test(txt)) return 'fedora';
    if (hasUnicodeTerm(txt, RE_HAT_SUN_FLOPPY)) return 'sun_hat';
    if (hasUnicodeTerm(txt, RE_HAT_VISOR)) return 'visor';
    if (hasUnicodeTerm(txt, RE_HAT_BUCKET)) return 'bucket';
    if (hasUnicodeTerm(txt, RE_HAT_TRAPPER)) return 'trapper';
    if (hasUnicodeTerm(txt, RE_HAT_LEGIONNAIRE)) return 'legionnaire';
    if (hasUnicodeTerm(txt, RE_HAT_BEANIE)) return 'beanie';
    if (hasUnicodeTerm(txt, RE_HAT_COWBOY)) return 'cowboy';
    if (hasUnicodeTerm(txt, RE_HAT_NEWSBOY)) return 'newsboy';
    if (hasUnicodeTerm(txt, RE_HAT_FLAT_CAP)) return 'flat_cap';
    if (hasUnicodeTerm(txt, RE_HAT_BRIMMED)) return 'fedora';
    if (hasUnicodeTerm(txt, RE_HAT_CAP_EXPLICIT)) return 'baseball_cap';
    return null;
  };

  let kind = classifyHatText(identityText);
  if (
    (!kind || kind === 'fedora' || kind === 'baseball_cap' || kind === 'sun_hat' || kind === 'bucket') &&
    !hasUnicodeTerm(fullText, RE_HAT_HIJAB) &&
    (hasUnicodeTerm(fullText, RE_HAT_LEGIONNAIRE) || hasAsymmetricNeckCapeMask)
  ) {
    kind = 'legionnaire';
  }
  if (!kind && hasUnicodeTerm(identityText, RE_HAT_CAP)) {
    kind = hasAsymmetricNeckCapeMask ? 'legionnaire' : 'baseball_cap';
  }
  if (!kind) {
    kind = classifyHatText(fullText);
  }
  if (!kind) {
    if (hasAsymmetricNeckCapeMask) kind = 'legionnaire';
    else if (hasUnicodeTerm(fullText, RE_HAT_CAP)) kind = 'baseball_cap';
    else if (maskBrimRatio >= 1.32 || aspect >= 1.18) kind = 'fedora';
    else kind = 'beanie';
  }
  if ((kind === 'bandana' || kind === 'headband') && (bandanaStyle === 'folded' || bandanaStyle === 'full')) {
    kind = bandanaStyle === 'folded' ? 'headband' : 'bandana';
  }

  const isBucket = kind === 'bucket' || /(?:bucket|כובע טמבל|כובע דלי|渔夫帽|バケット|버킷)/i.test(fullText);
  const isSunHat = kind === 'sun_hat' || /(?:sun\s*hat|sunhat|straw\s*hat|floppy|beach\s*hat|כובע שמש|כובע קש|草帽)/i.test(fullText);
  const isKippah = /(?:kippah|yarmulke|כיפה)/i.test(fullText);
  const isBeanieCuffed = kind === 'beanie' && !isKippah;

  // Continuous photo-driven crown height & brim width scaling anchored to skull rx/rz
  // (keeps default unmasked aspect=1.0 calls at 1.0x for backward compatibility).
  const safeImgAspect = Number.isFinite(aspect) && aspect > 0.25 ? aspect : 1.0;
  const hasAspectHint = Math.abs(safeImgAspect - 1.0) > 0.04;
  const baseCrownHWByKind = {
    baseball_cap: 0.62,
    flat_cap: 0.52,
    newsboy: 0.58,
    beanie: 0.88,
    fedora: 0.78,
    cowboy: 0.86,
    beret: 0.50,
    trapper: 0.78,
    legionnaire: 0.68,
    headscarf: 0.85,
  };
  const baseBrimByKind = {
    fedora: isSunHat ? 1.85 : (isBucket ? 1.38 : 1.48),
    cowboy: 1.58,
    legionnaire: 1.28,
  };
  const crownHeightScale = (hasMeasuredMask && maskCrownHWRatio !== null)
    ? clamp(Math.pow(maskCrownHWRatio / (baseCrownHWByKind[kind] || 0.72), 0.55), 0.78, 1.38)
    : (hasAspectHint && kind !== 'hijab' && kind !== 'bandana' && kind !== 'headband' && !isKippah)
      ? clamp(Math.pow((1 / safeImgAspect) / (baseCrownHWByKind[kind] || 0.78), 0.38), 0.84, 1.28)
      : 1.0;
  const brimRadiusScale = (hasMeasuredMask && (kind === 'fedora' || kind === 'cowboy' || kind === 'legionnaire'))
    ? clamp(Math.pow(maskBrimRatio / (baseBrimByKind[kind] || 1.45), 0.70), 0.72, 1.48)
    : (hasAspectHint && (kind === 'fedora' || kind === 'cowboy' || kind === 'legionnaire'))
      ? clamp(Math.pow(safeImgAspect / 1.15, 0.55), 0.78, 1.38)
      : 1.0;

  // Measured skull & brow anchors (kept strictly above avatar eyes: F >= 1.59, M >= 1.685)
  const cz = isMale ? (kind === 'baseball_cap' ? 0.020 : 0.019) : (kind === 'baseball_cap' ? 0.045 : 0.045);
  const yBrim = isKippah
    ? (isMale ? 1.75 : 1.655)
    : kind === 'beanie'
      ? (isMale ? 1.698 : 1.608)
      : kind === 'baseball_cap'
        ? (isMale ? 1.693 : 1.607)
        : (isMale ? 1.705 : 1.615);
  const off = clamp(Number.isFinite(layerOffset) ? layerOffset * 0.55 : 0.008, 0.004, 0.020);
  const capOff = (kind === 'baseball_cap' || kind === 'beanie') ? clamp(off * 0.30, 0.0018, 0.0036) : clamp(off, 0.004, 0.011);
  const rxBase = kind === 'baseball_cap'
    ? (isMale ? 0.0815 : 0.0785) + capOff
    : kind === 'beanie'
      ? (isKippah ? (isMale ? 0.0835 : 0.081) : (isMale ? 0.0835 : 0.0810)) + capOff
      : (isMale ? 0.090 : 0.088) + off;
  const rzBase = kind === 'baseball_cap'
    ? (isMale ? 0.1070 : 0.1000) + capOff
    : kind === 'beanie'
      ? (isKippah ? (isMale ? 0.104 : 0.098) : (isMale ? 0.107 : 0.100)) + capOff
      : (isMale ? 0.112 : 0.105) + off;

  const verts = [];
  const uvs = [];
  const deformWeights = [];
  const frontIndices = [];
  const backIndices = [];

  const analyzeHeadwearMask = (mask) => {
    const res = { vCrownBot: 0.04, vCrownTop: 0.94, hasTopKnob: false, hasSplitBraids: false };
    const rows = mask?.runsByRow;
    if (!Array.isArray(rows) || rows.length < 6) return res;
    const nx = Math.max(1, mask.nx || 40);
    const lastIdx = rows.length - 1;
    const rowStats = new Array(rows.length);
    let peakRunW = 0;
    for (let r = 0; r <= lastIdx; r++) {
      const v = 1 - r / lastIdx;
      const runs = (rows[r] || [])
        .map(([a, b]) => [clamp(a / nx, 0, 1), clamp(b / nx, 0, 1)])
        .filter(([a, b]) => b - a >= 0.02);
      let maxRunW = 0;
      let widestRun = null;
      for (const run of runs) {
        const rw = run[1] - run[0];
        if (rw > maxRunW) { maxRunW = rw; widestRun = run; }
      }
      let hasSplitGap = false;
      let leftRun = null;
      let rightRun = null;
      if (runs.length >= 2) {
        for (let k = 0; k < runs.length - 1; k++) {
          if (runs[k + 1][0] - runs[k][1] >= 0.18) {
            hasSplitGap = true;
            leftRun = runs[0];
            rightRun = runs[runs.length - 1];
            break;
          }
        }
      }
      if (maxRunW > peakRunW) peakRunW = maxRunW;
      rowStats[r] = { v, runs, maxRunW, widestRun, hasSplitGap, leftRun, rightRun };
    }
    if (peakRunW <= 0.10) return res;

    let vBot = 0.04;
    for (let r = lastIdx; r >= 0; r--) {
      if (rowStats[r].maxRunW >= 0.55 * peakRunW) {
        vBot = rowStats[r].v;
        break;
      }
    }
    let vTop = 0.94;
    for (let r = 0; r <= lastIdx; r++) {
      if (rowStats[r].maxRunW >= 0.42 * peakRunW) {
        vTop = rowStats[r].v;
        break;
      }
    }
    if (vTop - vBot < 0.22) {
      vBot = 0.04;
      vTop = 0.94;
    }

    let hasTopKnob = false;
    if (vTop <= 0.88) {
      for (let r = 0; r <= lastIdx; r++) {
        const st = rowStats[r];
        if (st.v > vTop + 0.01 && st.maxRunW > 0 && st.maxRunW < 0.40 * peakRunW && st.widestRun) {
          const mid = (st.widestRun[0] + st.widestRun[1]) * 0.5;
          if (Math.abs(mid - 0.5) <= 0.24) {
            hasTopKnob = true;
            break;
          }
        }
      }
    }

    let hasSplitBraids = false;
    if (vBot >= 0.20) {
      for (let r = 0; r <= lastIdx; r++) {
        const st = rowStats[r];
        if (st.v < vBot - 0.01 && st.hasSplitGap && st.leftRun && st.rightRun) {
          if (st.leftRun[0] < 0.44 && st.rightRun[1] > 0.56) {
            hasSplitBraids = true;
            break;
          }
        }
      }
    }

    return { vCrownBot: vBot, vCrownTop: vTop, hasTopKnob, hasSplitBraids };
  };

  const maskInfo = analyzeHeadwearMask(shellMask);
  const atlasMeta = headwearLayout?.hasMultiViewAtlas ? headwearLayout : null;
  const atlasPanV0 = atlasMeta?.panoramaVMin ?? 0.02;
  const atlasPanV1 = atlasMeta?.panoramaVMax ?? 0.76;
  const atlasTopV1 = atlasMeta?.crownTopVMax ?? 0.98;
  const atlasPanSpan = atlasPanV1 - atlasPanV0;
  // Continuous un-wrapped U for RepeatWrapping atlas so seams crossing +-PI never invert interpolation
  const mapAtlasU = (theta) => 0.5 + theta / (2 * Math.PI);
  const mapAtlasPanV = (vRel) => clamp(atlasPanV0 + clamp(vRel, 0, 1) * atlasPanSpan, atlasPanV0, atlasPanV1);
  const mapAtlasCrownV = (vRelPan, vHeightFrac) => {
    const panV = mapAtlasPanV(vRelPan);
    const domeT = smoothstep(0.55, 0.96, vHeightFrac);
    return clamp(panV + (atlasTopV1 - panV) * domeT, atlasPanV0, atlasTopV1);
  };
  const clampUVToOpaqueRow = (u, v, inset = 0.03) => {
    const [uMinR, uMaxR] = sampleOpaqueUSpan(shellMask, v, 'full');
    if (uMaxR - uMinR <= inset * 2.2) return clamp(u, 0.18, 0.82);
    return clamp(u, uMinR + inset, uMaxR - inset);
  };

  let hijabWeldPairs = null;
  let hijabBackPoleRange = null;
  let hijabHemVertStart = null;
  if (kind === 'hijab') {
    // Dedicated Anatomical 3D Hijab Shell (smooth rounded front-polar spherical wrap +
    // conforming neck wrap & curved U-hem shoulder/chest drape with strict shared UV contract):
    //   - Primary cloth vertices (crown, rounded back, sides, face-frame rim, neck, shoulders, chest):
    //     u in [0.05, 0.95], v in [0.18, 0.95]
    //   - Bottom-most hem / lace-trim ring ONLY (y-lowest drape skirt ring):
    //     u in [0.05, 0.95], v in [0.02, 0.16]
    const hOff = clamp(off, 0.005, 0.012);
    const yC = isMale ? 1.676 : 1.576;
    const zC = isMale ? 0.046 : 0.040;
    const rxHead = (isMale ? 0.102 : 0.098) + hOff * 0.5;
    const ryTop = (isMale ? 0.141 : 0.138) + hOff * 0.5;
    const ryBot = isMale ? 0.126 : 0.123;
    const rzFront = (isMale ? 0.125 : 0.122) + hOff * 0.5;
    const rzBack = (isMale ? 0.128 : 0.120) + hOff * 0.5;

    // Part 1: Smooth Rounded Cranial Wrap (front-polar ellipsoid -> zero back corner, zero crown/forehead poke)
    const nAlpha = 24;
    const nPhi = 48;
    const alphaForehead = isMale ? 0.325 : 0.335;
    const alphaChin = isMale ? 1.23 : 1.25;
    const hoodStartIdx = verts.length / 3;
    hijabWeldPairs = [];

    for (let i = 0; i <= nAlpha; i++) {
      const uRing = i / nAlpha;
      const isBackPole = i === nAlpha;
      for (let j = 0; j <= nPhi; j++) {
        const phi = -Math.PI + (j / nPhi) * 2 * Math.PI;
        const uPhi = 0.5 * (1 - Math.cos(phi));
        const alphaOpen = alphaForehead + (alphaChin - alphaForehead) * Math.pow(uPhi, 0.90);
        const alpha = alphaOpen + (Math.PI - alphaOpen) * uRing;

        const sinA = isBackPole ? 0 : Math.sin(alpha);
        const cosA = isBackPole ? -1 : Math.cos(alpha);
        const sinP = Math.sin(phi);
        const cosP = Math.cos(phi);
        const ry = cosP >= 0 ? ryTop : ryBot;
        const rz = cosA >= 0 ? rzFront : rzBack;

        // Ultra-subtle organic wrap ripple (<= 1.2 mm), fading smoothly to zero at rim and rear pole
        const wrapRipple =
          0.0012 *
          Math.sin(phi * 3.0 + uRing * 4.5) *
          Math.sin(uRing * Math.PI) *
          smoothstep(0.15, 0.55, uPhi);

        const x = isBackPole ? 0 : (rxHead + wrapRipple * 0.6) * sinA * sinP;
        const y = isBackPole ? yC : yC + (ry + wrapRipple * 0.5) * sinA * cosP;
        const z = zC + (rz + (cosA < 0 ? wrapRipple : 0)) * cosA;

        verts.push(x, y, z);
        // Track cranial morph scale (tall/short head expansion) so scalp/forehead never pokes from top-down view
        deformWeights.push(1.0);

        const uRaw = clamp(0.5 + 0.42 * sinA * sinP, 0.06, 0.94);
        const vRaw = clamp(0.92 - 0.44 * uRing - 0.14 * uPhi * (1 - uRing), 0.22, 0.94);
        uvs.push(uRaw, vRaw);
      }
      const rowStart = hoodStartIdx + i * (nPhi + 1);
      hijabWeldPairs.push([rowStart, rowStart + nPhi]);
      if (isBackPole) {
        hijabBackPoleRange = [rowStart, rowStart + nPhi];
      }
    }

    for (let i = 0; i < nAlpha; i++) {
      for (let j = 0; j < nPhi; j++) {
        const a = hoodStartIdx + i * (nPhi + 1) + j;
        const b = a + 1;
        const c = a + (nPhi + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }
    }

    // Part 2: Conforming Neck Wrap & Shoulder-to-Shoulder Curved Arch Drape (no vertical skirting)
    // (suppressed under raised hood so exterior cape tucks cleanly inside the hoodie collar without bleeding)
    if (!hasHoodOn) {
      const nyDrape = 18;
      const nxDrape = 48;
      const drapeStartIdx = verts.length / 3;
      const neckClear = Math.max(0.014, hOff * 1.45);

      const yTopFront = isMale ? 1.574 : 1.476;
      const yTopSide = isMale ? 1.610 : 1.514;
      const yTopBack = isMale ? 1.640 : 1.544;

      const yBotFront = isMale ? 1.295 : 1.215;
      const yBotSide = isMale ? 1.440 : 1.352;
      const yBotBack = isMale ? 1.325 : 1.245;

      const evalHijabDrapeTop = (theta) => {
        const cosT = Math.cos(theta);
        const fW = Math.pow(Math.max(0, cosT), 1.4);
        const bW = Math.pow(Math.max(0, -cosT), 1.3);
        const yDesired = yTopSide + (yTopFront - yTopSide) * fW + (yTopBack - yTopSide) * bW;
        const anat = sampleAnatomicalNeckRing(Math.min(yDesired, isMale ? 1.585 : 1.490), theta, isMale, neckClear);
        // Tuck seamlessly INSIDE the lower boundary of Part 1 (under chin, below jaw, and inside rear occiput)
        // so zero neck/nape skin gap or inward pinch exists from side, oblique, or back angles.
        const zChinAnchor = isMale ? 0.095 : 0.086;
        const zNapeAnchor = isMale ? -0.070 : -0.075;
        let zCol = anat.z;
        if (cosT > 0) zCol = zCol * (1 - fW * 0.45) + Math.max(zCol, zChinAnchor) * (fW * 0.45);
        if (cosT < 0) zCol = zCol * (1 - bW * 0.65) + Math.min(zCol, zNapeAnchor) * (bW * 0.65);

        // Enforce exact geometric overlap above Part 1's lower ellipsoid wall at (anat.x, zCol)
        const radSq = (anat.x / rxHead) ** 2 + ((zCol - zC) / (zCol >= zC ? rzFront : rzBack)) ** 2;
        const yEllipWall = yC - ryBot * Math.sqrt(Math.max(0, 1 - Math.min(1, radSq)));
        const yCol = Math.max(yDesired, yEllipWall + 0.020);
        return { x: anat.x, y: yCol, z: zCol, rx: Math.abs(anat.x) };
      };

      const shoulderSpanX = (isMale ? 0.250 : 0.218) + hOff * 0.5;

      for (let i = 0; i <= nyDrape; i++) {
        const isHemRing = i === nyDrape;
        const vDrape = isHemRing ? 1.0 : (i / (nyDrape - 1)) * 0.90;
        const fSpread = Math.pow(smoothstep(0.02, 1.0, vDrape), 0.55);
        const fChest = Math.pow(smoothstep(0.00, 0.85, vDrape), 0.62);
        const vTex = isHemRing ? 0.06 : clamp(0.54 - (i / (nyDrape - 1)) * (0.54 - 0.185), 0.185, 0.54);

        for (let j = 0; j <= nxDrape; j++) {
          const theta = -Math.PI + (j / nxDrape) * 2 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const pTop = evalHijabDrapeTop(theta);

          let x;
          let y;
          let z;
          if (i === 0) {
            x = pTop.x;
            y = pTop.y;
            z = pTop.z;
          } else {
            const frontW = Math.pow(Math.max(0, cosT), 1.35);
            const backW = Math.pow(Math.max(0, -cosT), 1.35);
            const sideW = Math.max(0, 1 - frontW - backW * 0.85);
            const yBot = yBotSide + (yBotFront - yBotSide) * frontW + (yBotBack - yBotSide) * backW;
            // Arch smoothly upward over the trapezius/deltoid ridge before meeting the shoulder edge
            const yBlend = vDrape + (Math.pow(vDrape, 1.38) - vDrape) * sideW;
            y = pTop.y + (yBot - pTop.y) * yBlend;

            const torsoSl = defaultGetTorsoSlice(y, isMale);
            const anatNeck = sampleAnatomicalNeckRing(Math.max(y, isMale ? 1.485 : 1.400), theta, isMale, neckClear);
            const clothClr = 0.015 + 0.006 * vDrape;

            // Smooth diagonal slope along shoulders terminating at outer shoulder crest (zero vertical cylinder skirt)
            const archWidth = shoulderSpanX * (1 - 0.12 * (frontW + backW));
            const rxTarget = Math.max(anatNeck.rx, torsoSl.rx + clothClr + 0.005, pTop.rx + (archWidth - pTop.rx) * fSpread);

            const zShoulderFront = (isMale ? 0.068 : 0.064) + 0.012 * vDrape;
            const zShoulderBack = (isMale ? -0.072 : -0.070) - 0.008 * vDrape;
            const zFrontTarget = Math.max(anatNeck.z, torsoSl.cz + torsoSl.rzFront + clothClr + 0.004, zShoulderFront);
            const zBackTarget = Math.min(anatNeck.z, torsoSl.cz - torsoSl.rzBack - clothClr - 0.006, zShoulderBack);

        // Strictly 2*pi-periodic folds (integer harmonics in theta) so j=0 and j=nxDrape weld seamlessly along the back midline
            const pleat =
              0.0024 *
              (0.5 + 0.5 * Math.cos(theta * 6.0 + 0.35 * Math.sin(vDrape * Math.PI))) *
              smoothstep(0.10, 0.50, vDrape);
            const wrapWave =
              0.0018 *
              (0.5 + 0.5 * Math.cos(theta * 2.0 - vDrape * 3.0 * Math.PI)) *
              smoothstep(0.08, 0.40, vDrape) *
              (1 - 0.3 * vDrape);
            const foldOut = pleat + wrapWave;

            const xTarget = (rxTarget + foldOut * 0.35) * sinT;
            const cosFull = Math.sign(cosT) * Math.pow(Math.abs(cosT), 0.72);
            const zBase =
              cosT >= 0
                ? torsoSl.cz + (zFrontTarget - torsoSl.cz + foldOut) * cosFull
                : torsoSl.cz + (zBackTarget - torsoSl.cz - foldOut * 0.6) * (-cosFull);

            x = pTop.x * (1 - fSpread) + xTarget * fSpread;
            z = pTop.z * (1 - fChest) + zBase * fChest;
            if (cosT >= 0.15) z = Math.max(z, torsoSl.cz + torsoSl.rzFront * cosFull + 0.012 * fChest);
            if (cosT <= -0.15) z = Math.min(z, torsoSl.cz - torsoSl.rzBack * (-cosFull) - 0.012 * fChest);
          }

          if (j === nxDrape) {
            const firstIdx = drapeStartIdx + i * (nxDrape + 1);
            x = verts[firstIdx * 3];
            y = verts[firstIdx * 3 + 1];
            z = verts[firstIdx * 3 + 2];
          }

          verts.push(x, y, z);
          deformWeights.push(1.0);

          const uDrape = clamp(0.5 + 0.42 * sinT, 0.06, 0.94);
          uvs.push(uDrape, vTex);
        }
      }

      hijabHemVertStart = drapeStartIdx + nyDrape * (nxDrape + 1);

      for (let i = 0; i < nyDrape; i++) {
        for (let j = 0; j < nxDrape; j++) {
          const a = drapeStartIdx + i * (nxDrape + 1) + j;
          const b = a + 1;
          const c = a + (nxDrape + 1);
          const d = c + 1;
          frontIndices.push(a, c, b, b, c, d);
        }
      }

      for (let i = 0; i <= nyDrape; i++) {
        const rowBase = drapeStartIdx + i * (nxDrape + 1);
        hijabWeldPairs.push([rowBase, rowBase + nxDrape]);
      }
    }
  } else if (kind === 'flat_cap') {
    // Dedicated British Ivy / Duckbill Flat Cap:
    // 1. Snug occipital/brow headband hiding temple hair cleanly (zero brow hair poke or gap).
    // 2. Classic sleek forward-canted teardrop wedge crown curving gently inward to a broad top
    //    deck, tapering cleanly forward onto the curved stiff visor (matching flat-cap side profile).
    // 3. Elevated-front planar (x, z - dy) UVs strictly clamped inside opaque cloth bounds
    //    [vClothMin..vClothMax] and clampUVToOpaqueRow so shadow/arch background never leaks in.
    const nyC = 18;
    const nxC = 32;
    const fcCz = isMale ? 0.019 : 0.041;
    const fcRx = isMale ? 0.0840 : 0.0825;
    const fcRz = isMale ? 0.105 : 0.101;
    const yBand = isMale ? 1.696 : 1.606;
    const crownRise = (isMale ? 0.089 : 0.082) * crownHeightScale;

    const clothSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vClothMin = clamp(maskInfo.vCrownBot + 0.10 * clothSpan, 0.14, 0.45);
    const vClothMax = clamp(maskInfo.vCrownTop - 0.08 * clothSpan, 0.62, 0.88);
    const [uMinMid, uMaxMid] = sampleOpaqueUSpan(shellMask, (vClothMin + vClothMax) * 0.5, 'full');
    const [uMinTop, uMaxTop] = sampleOpaqueUSpan(shellMask, clamp(vClothMax - 0.06, 0.25, 0.85), 'full');
    const uSafeMin = Math.max(uMinMid, uMinTop);
    const uSafeMax = Math.min(uMaxMid, uMaxTop);
    const hasSafeSpan = uSafeMax - uSafeMin > 0.20;
    const uCapMin = hasSafeSpan ? uSafeMin : uMinMid;
    const uCapMax = hasSafeSpan ? uSafeMax : uMaxMid;
    const uCapCenter = (uCapMin + uCapMax) * 0.5;
    const uEll = Math.min(0.30, Math.max(0.14, (uCapMax - uCapMin) * 0.42));
    const vCapCenter = (vClothMin + vClothMax) * 0.5;
    const vEll = Math.min(0.24, Math.max(0.10, (vClothMax - vClothMin) * 0.46));

    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC; // 0 = snug headband rim, 1 = broad flat deck center
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      // Rounded-flat crown deck clearing retracted skull & hair cleanly while sloping cleanly from sides
      const deckH = Math.pow(sinV, 0.42) * crownRise;
      // Gently tapered ivy dome: snug skull band -> slight lower cheek curve -> smoothly tapered top
      const midSwell = Math.sin(Math.pow(v, 0.85) * Math.PI);
      const rxRing = v === 1 ? 0 : fcRx * (0.98 * Math.pow(cosV, 0.88) + midSwell * 0.075);
      const rzRing = v === 1 ? 0 : fcRz * (Math.pow(cosV, 0.84) + midSwell * 0.045);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);

        // Rear band hugs occiput (-2.1 cm), front brow clears upper forehead corners & sits flush on visor root
        const yBandContour = -0.021 * Math.pow(backW, 1.3) - 0.004 * Math.pow(frontW, 1.2);
        const backHugInset = -0.002 * Math.pow(backW, 1.4) * (1 - v);
        // Classic British wedge slope fading smoothly to 0 at v=1 via cosV (zero apex bump!)
        const wedgeCant = (-0.017 * Math.pow(frontW, 1.15) + 0.005 * Math.pow(backW, 1.2)) * Math.sin(v * Math.PI) * cosV;
        // Forward-extended crown apron + brow root clearance ahead of forehead corners (z ~ 0.118 at +-30deg)
        const browClearZ = 0.015 * Math.pow(frontW, 1.05) * Math.pow(1 - v, 0.7);
        const noseCurve = Math.sin(Math.pow(v, 0.45) * Math.PI);
        const zForwardPull = browClearZ + 0.026 * Math.pow(frontW, 1.35) * noseCurve * (1 - 0.25 * v);
        const frontSealDrop = -0.006 * Math.pow(frontW, 1.4) * Math.sin(clamp(v / 0.40, 0, 1) * Math.PI) * cosV;
        const frontTaperX = 1.0 - (0.04 + 0.10 * Math.pow(v, 0.6)) * Math.pow(frontW, 1.4);

        const x = rxRing * frontTaperX * sinT;
        const z = fcCz + rzRing * cosT + zForwardPull + backHugInset;
        const y = yBand + yBandContour * (1 - Math.pow(v, 0.85)) + deckH + wedgeCant + frontSealDrop;

        verts.push(x, y, z);
        deformWeights.push(0.0);

        // Elevated-front orthographic UVs (x, z vs height) clamped strictly inside opaque crown cloth
        const nxPlanar = clamp(x / (fcRx * 1.06), -1, 1);
        const nzTilted = clamp(
          ((z - fcCz) / (fcRz * 1.15)) * 0.64 - (((y - yBand) / crownRise) - 0.45) * 0.48,
          -1,
          1,
        );
        const vTex = atlasMeta
          ? mapAtlasCrownV(clamp(0.45 + v * 0.45, 0.35, 0.95), v)
          : clamp(vCapCenter - nzTilted * vEll, vClothMin, vClothMax);
        const uTex = atlasMeta
          ? mapAtlasU(theta)
          : clampUVToOpaqueRow(uCapCenter + nxPlanar * uEll, vTex, 0.04);
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // 2. Integrated Stiff Curved Peak seated strictly inside & beneath front crown rim (zero pinhole gap)
    const peakLen = isMale ? 0.062 : 0.056;
    const billThick = 0.0046;
    const nyB = 6;
    const nxB = 22;
    const vPeakMin = clamp(vClothMin + 0.04 * clothSpan, vClothMin, vClothMax - 0.08);
    const vPeakMax = clamp(vClothMin + 0.22 * clothSpan, vPeakMin + 0.04, vClothMax);
    const buildPeakLayer = (yOff, flip) => {
      const startIdx = verts.length / 3;
      for (let i = 0; i <= nyB; i++) {
        const vb = i / nyB; // 0 = anchored deep inside forehead band, 1 = curved front peak tip
        const edgeRound = Math.max(0.45, Math.sin(vb * Math.PI));
        for (let j = 0; j <= nxB; j++) {
          const ub = j / nxB;
          const uCentered = (ub - 0.5) * 2; // -1 .. +1
          const theta = uCentered * 0.42 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const crescent = Math.pow(Math.max(0, Math.cos(uCentered * Math.PI * 0.5)), 1.25);
          const extendR = vb * peakLen * crescent;
          const x = (fcRx * 0.92 + extendR * 0.14) * sinT;
          const z = fcCz + (fcRz * 0.85 + extendR) * cosT;
          const yCenter = yBand + 0.002 * (1 - vb) - 0.003 * cosT - vb * (0.009 * crescent);
          const y = yCenter + yOff * edgeRound * Math.max(0.30, crescent);
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const nxPeak = clamp(x / (fcRx * 1.06), -1, 1);
          const vTex = atlasMeta
            ? mapAtlasPanV(clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax))
            : clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax);
          const uTex = atlasMeta
            ? mapAtlasU(theta)
            : clampUVToOpaqueRow(uCapCenter + nxPeak * uEll * 0.90, vTex, 0.04);
          uvs.push(uTex, vTex);
        }
      }
      for (let i = 0; i < nyB; i++) {
        for (let j = 0; j < nxB; j++) {
          const a = startIdx + i * (nxB + 1) + j;
          const b = a + 1;
          const c = a + (nxB + 1);
          const d = c + 1;
          if (flip) frontIndices.push(a, b, c, b, d, c);
          else frontIndices.push(a, c, b, b, c, d);
        }
      }
      return startIdx;
    };
    const topPeakIdx = buildPeakLayer(+billThick * 0.5, false);
    const botPeakIdx = buildPeakLayer(-billThick * 0.5, true);
    const rimRowOff = nyB * (nxB + 1);
    for (let j = 0; j < nxB; j++) {
      const t0 = topPeakIdx + rimRowOff + j;
      const t1 = t0 + 1;
      const b0 = botPeakIdx + rimRowOff + j;
      const b1 = b0 + 1;
      frontIndices.push(t0, b0, t1, t1, b0, b1);
    }
  } else if (kind === 'newsboy') {
    // Dedicated 8-Panel Newsboy / Gatsby / Baker Boy Cap:
    // 1. Snug occipital/brow headband clearing forehead corners cleanly.
    // 2. Fuller bloused 8-panel crown with subtle panel lobe puff and forward overhang over the visor.
    // 3. Integrated stiff curved peak seated inside and beneath the bloused front crown rim.
    // 4. Classic 3D fabric-covered button at the crown apex (0, yBand + crownRise, nbCz).
    const nyC = 18;
    const nxC = 32;
    const nbCz = isMale ? 0.019 : 0.041;
    const nbRx = isMale ? 0.091 : 0.088;
    const nbRz = isMale ? 0.111 : 0.106;
    const yBand = isMale ? 1.696 : 1.606;
    const crownRise = (isMale ? 0.098 : 0.090) * crownHeightScale;

    const clothSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vClothMin = clamp(maskInfo.vCrownBot + 0.10 * clothSpan, 0.14, 0.45);
    const vClothMax = clamp(maskInfo.vCrownTop - 0.08 * clothSpan, 0.62, 0.88);
    const [uMinMid, uMaxMid] = sampleOpaqueUSpan(shellMask, (vClothMin + vClothMax) * 0.5, 'full');
    const [uMinTop, uMaxTop] = sampleOpaqueUSpan(shellMask, clamp(vClothMax - 0.06, 0.25, 0.85), 'full');
    const uSafeMin = Math.max(uMinMid, uMinTop);
    const uSafeMax = Math.min(uMaxMid, uMaxTop);
    const hasSafeSpan = uSafeMax - uSafeMin > 0.20;
    const uCapMin = hasSafeSpan ? uSafeMin : uMinMid;
    const uCapMax = hasSafeSpan ? uSafeMax : uMaxMid;
    const uCapCenter = (uCapMin + uCapMax) * 0.5;
    const uEll = Math.min(0.30, Math.max(0.14, (uCapMax - uCapMin) * 0.42));
    const vCapCenter = (vClothMin + vClothMax) * 0.5;
    const vEll = Math.min(0.24, Math.max(0.10, (vClothMax - vClothMin) * 0.46));

    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const deckH = Math.pow(sinV, 0.50) * crownRise;
      const midSwell = Math.sin(Math.pow(v, 0.82) * Math.PI);
      const rxBaseRing = v === 1 ? 0 : nbRx * (0.94 * Math.pow(cosV, 0.78) + midSwell * 0.16);
      const rzBaseRing = v === 1 ? 0 : nbRz * (0.96 * Math.pow(cosV, 0.76) + midSwell * 0.12);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);

        // Subtle 8-panel bloused lobes fading to 0 at headband (v=0) and button apex (v=1)
        const panelPuff = 0.0028 * Math.abs(Math.sin(4 * theta)) * Math.sin(v * Math.PI) * cosV;
        const rxRing = v === 1 ? 0 : rxBaseRing + panelPuff;
        const rzRing = v === 1 ? 0 : rzBaseRing + panelPuff;

        const yBandContour = -0.021 * Math.pow(backW, 1.3) - 0.004 * Math.pow(frontW, 1.2);
        const backHugInset = -0.002 * Math.pow(backW, 1.4) * (1 - v);
        // Classic forward-bloused newsboy overhang over the stiff peak
        const browClearZ = 0.014 * Math.pow(frontW, 1.05) * Math.pow(1 - v, 0.7);
        const overhangCurve = Math.sin(Math.pow(v, 0.55) * Math.PI);
        const zForwardPull = browClearZ + 0.024 * Math.pow(frontW, 1.25) * overhangCurve * (1 - 0.30 * v);
        const frontDrop = -0.008 * Math.pow(frontW, 1.3) * Math.sin(v * Math.PI) * cosV;
        const frontTaperX = 1.0 - 0.04 * Math.pow(v, 0.6) * Math.pow(frontW, 1.4);

        const x = rxRing * frontTaperX * sinT;
        const z = nbCz + rzRing * cosT + zForwardPull + backHugInset;
        const y = yBand + yBandContour * (1 - Math.pow(v, 0.85)) + deckH + frontDrop;

        verts.push(x, y, z);
        deformWeights.push(0.0);

        const nxPlanar = clamp(x / (nbRx * 1.12), -1, 1);
        const nzTilted = clamp(
          ((z - nbCz) / (nbRz * 1.18)) * 0.64 - (((y - yBand) / crownRise) - 0.45) * 0.48,
          -1,
          1,
        );
        const vTex = atlasMeta
          ? mapAtlasCrownV(clamp(0.45 + v * 0.45, 0.35, 0.95), v)
          : clamp(vCapCenter - nzTilted * vEll, vClothMin, vClothMax);
        const uTex = atlasMeta
          ? mapAtlasU(theta)
          : clampUVToOpaqueRow(uCapCenter + nxPlanar * uEll, vTex, 0.04);
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // 2. Integrated Stiff Curved Peak seated inside & beneath the bloused front crown rim
    const peakLen = isMale ? 0.058 : 0.052;
    const billThick = 0.0046;
    const nyB = 6;
    const nxB = 22;
    const vPeakMin = clamp(vClothMin + 0.04 * clothSpan, vClothMin, vClothMax - 0.08);
    const vPeakMax = clamp(vClothMin + 0.22 * clothSpan, vPeakMin + 0.04, vClothMax);
    const buildNbPeakLayer = (yOff, flip) => {
      const startIdx = verts.length / 3;
      for (let i = 0; i <= nyB; i++) {
        const vb = i / nyB;
        const edgeRound = Math.max(0.45, Math.sin(vb * Math.PI));
        for (let j = 0; j <= nxB; j++) {
          const ub = j / nxB;
          const uCentered = (ub - 0.5) * 2;
          const theta = uCentered * 0.41 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const crescent = Math.pow(Math.max(0, Math.cos(uCentered * Math.PI * 0.5)), 1.25);
          const extendR = vb * peakLen * crescent;
          const x = (nbRx * 0.86 + extendR * 0.14) * sinT;
          const z = nbCz + (nbRz * 0.82 + extendR) * cosT;
          const yCenter = yBand + 0.002 * (1 - vb) - 0.003 * cosT - vb * (0.009 * crescent);
          const y = yCenter + yOff * edgeRound * Math.max(0.30, crescent);
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const nxPeak = clamp(x / (nbRx * 1.12), -1, 1);
          const vTex = atlasMeta
            ? mapAtlasPanV(clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax))
            : clamp(vPeakMax - vb * (vPeakMax - vPeakMin), vClothMin, vClothMax);
          const uTex = atlasMeta
            ? mapAtlasU(theta)
            : clampUVToOpaqueRow(uCapCenter + nxPeak * uEll * 0.90, vTex, 0.04);
          uvs.push(uTex, vTex);
        }
      }
      for (let i = 0; i < nyB; i++) {
        for (let j = 0; j < nxB; j++) {
          const a = startIdx + i * (nxB + 1) + j;
          const b = a + 1;
          const c = a + (nxB + 1);
          const d = c + 1;
          if (flip) frontIndices.push(a, b, c, b, d, c);
          else frontIndices.push(a, c, b, b, c, d);
        }
      }
      return startIdx;
    };
    const topNbPeakIdx = buildNbPeakLayer(+billThick * 0.5, false);
    const botNbPeakIdx = buildNbPeakLayer(-billThick * 0.5, true);
    const rimNbRowOff = nyB * (nxB + 1);
    for (let j = 0; j < nxB; j++) {
      const t0 = topNbPeakIdx + rimNbRowOff + j;
      const t1 = t0 + 1;
      const b0 = botNbPeakIdx + rimNbRowOff + j;
      const b1 = b0 + 1;
      frontIndices.push(t0, b0, t1, t1, b0, b1);
    }

    // 3. Classic Fabric-Covered Top Button at the 8-Panel Crown Apex (suppressed under raised hood)
    if (!hasHoodOn) {
      const rBtn = 0.0115;
      const hBtn = 0.0068;
      const nyBtn = 5;
      const nxBtn = 16;
      const yApex = yBand + crownRise;
      const btnStartIdx = verts.length / 3;
      const vBtn = clamp(vClothMax - 0.04 * clothSpan, vClothMin, vClothMax);
      for (let i = 0; i <= nyBtn; i++) {
        const tBtn = i / nyBtn; // 0 = tucked base rim, 0.25 = outer equator, 1 = domed center top
        let rRing;
        let yRel;
        if (tBtn <= 0.25) {
          const s = tBtn / 0.25;
          rRing = rBtn * (0.72 + 0.28 * s);
          yRel = -0.0015 + s * 0.0028;
        } else {
          const s = (tBtn - 0.25) / 0.75; // 0 .. 1 dome
          rRing = s === 1 ? 0 : rBtn * Math.cos(s * Math.PI * 0.5);
          yRel = 0.0013 + Math.sin(s * Math.PI * 0.5) * (hBtn - 0.0028);
        }
        for (let j = 0; j <= nxBtn; j++) {
          const th = -Math.PI + (j / nxBtn) * 2 * Math.PI;
          const x = rRing * Math.sin(th);
          const z = nbCz + rRing * Math.cos(th);
          const y = yApex + yRel;
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const uBtn = clampUVToOpaqueRow(uCapCenter + 0.05 * Math.sin(th), vBtn, 0.04);
          uvs.push(uBtn, clamp(vBtn - tBtn * 0.04, vClothMin, vClothMax));
        }
      }
      for (let i = 0; i < nyBtn; i++) {
        for (let j = 0; j < nxBtn; j++) {
          const a = btnStartIdx + i * (nxBtn + 1) + j;
          const b = a + 1;
          const c = a + (nxBtn + 1);
          const d = c + 1;
          frontIndices.push(a, c, b, b, c, d);
        }
      }
    }
  } else if (kind === 'trapper') {
    // Dedicated Quilted Trapper / Ushanka / Aviator Hat:
    // 1. Insulated dome crown clearing male/female retracted skull + hair cleanly, with
    //    elevated planar UVs mapped strictly into the upper crown cloth (never dipping into chin gap).
    // 2. Compact thick padded front brow peak / upturned cuff nested seamlessly into forehead rim.
    // 3. Double-sided volumetric hanging left/right earflaps flared smoothly outside avatar ears
    //    (|x| >= 0.095 at ear height so ears never clip) tapering beside jawline + rear nape curtain.
    const trCz = isMale ? 0.019 : 0.042;
    const trRx = (isMale ? 0.0845 : 0.0820) + capOff * 0.4;
    const trRz = (isMale ? 0.109 : 0.102) + capOff * 0.4;
    const yBand = isMale ? 1.696 : 1.608;
    const crownH = (isMale ? 0.092 : 0.085) * crownHeightScale;

    const [uMinCrown, uMaxCrown] = sampleOpaqueUSpan(shellMask, 0.72, 'full');
    const [uMinMid, uMaxMid] = sampleOpaqueUSpan(shellMask, 0.56, 'full');
    const uSafeMin = Math.max(uMinCrown, uMinMid);
    const uSafeMax = Math.min(uMaxCrown, uMaxMid);
    const uCrownMin = uSafeMax - uSafeMin > 0.18 ? uSafeMin : uMinCrown;
    const uCrownMax = uSafeMax - uSafeMin > 0.18 ? uSafeMax : uMaxCrown;
    const uCrownC = (uCrownMin + uCrownMax) * 0.5;
    const uCrownHalf = Math.min(0.30, Math.max(0.14, (uCrownMax - uCrownMin) * 0.43));

    const [uMinFlapRow, uMaxFlapRow] = sampleOpaqueUSpan(shellMask, 0.25, 'full');
    const flapRowWidth = Math.max(0.40, uMaxFlapRow - uMinFlapRow);
    // Anchor earflap UVs strictly inside the outer 18% left/right flap fabric strips so chin gaps are never sampled
    const uFlapMinL = clamp(uMinFlapRow + 0.04, 0.08, 0.26);
    const uFlapMaxL = clamp(uFlapMinL + flapRowWidth * 0.16, uFlapMinL + 0.06, 0.30);
    const uFlapMaxR = clamp(uMaxFlapRow - 0.04, 0.74, 0.92);
    const uFlapMinR = clamp(uFlapMaxR - flapRowWidth * 0.16, 0.70, uFlapMaxR - 0.06);

    // Part A: Insulated quilted crown dome
    const nyC = 16;
    const nxC = 32;
    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const domeH = Math.pow(sinV, 0.74) * crownH;
      const rxRing = v === 1 ? 0 : trRx * (1.0 - 0.04 * v) * Math.pow(cosV, 0.68);
      const rzRing = v === 1 ? 0 : trRz * Math.pow(cosV, 0.68);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const yRimTilt = (-0.004 * frontW - 0.014 * Math.pow(backW, 1.3)) * (1 - v);
        const browFwd = 0.010 * Math.pow(frontW, 1.1) * Math.pow(1 - v, 0.8);
        const x = rxRing * sinT;
        const z = trCz + rzRing * cosT + browFwd;
        const y = yBand + domeH + yRimTilt;

        verts.push(x, y, z);
        deformWeights.push(0.0);
        const nxP = clamp(x / (trRx * 1.05), -1, 1);
        const nzP = clamp(((z - trCz) / (trRz * 1.12)) * 0.62 - ((y - yBand) / crownH - 0.45) * 0.42, -1, 1);
        const uTex = atlasMeta ? mapAtlasU(theta) : clamp(uCrownC + nxP * uCrownHalf, uCrownMin + 0.03, uCrownMax - 0.03);
        const vTex = atlasMeta ? mapAtlasCrownV(clamp(0.55 + v * 0.38, 0.50, 0.94), v) : clamp(0.74 - nzP * 0.13, 0.58, 0.91);
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part B: Compact thick padded front brow peak / cuff (seated inside forehead rim, zero pinhole gap)
    const peakStart = verts.length / 3;
    const nxP = 22;
    const peakMaxA = 0.36 * Math.PI;
    const peakLen = isMale ? 0.025 : 0.022;
    // Closed padded bolster cross-section: [radFrac, yOffMeters, vTex]
    const bolsterLoop = [
      [-0.08,  0.006, 0.56], // anchored inside front brow band
      [ 0.15,  0.008, 0.54],
      [ 0.62,  0.006, 0.50],
      [ 0.96,  0.001, 0.46],
      [ 1.00, -0.004, 0.44],
      [ 0.72, -0.007, 0.46],
      [ 0.18, -0.006, 0.50],
      [-0.08, -0.003, 0.54],
    ];
    for (let s = 0; s < bolsterLoop.length; s++) {
      const [rFrac, yOff, vP] = bolsterLoop[s];
      const extF = Math.max(0, rFrac);
      const tuck = rFrac < 0 ? 0.93 : 1.0;
      for (let j = 0; j <= nxP; j++) {
        const ub = j / nxP;
        const uC = (ub - 0.5) * 2;
        const theta = uC * peakMaxA;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const crescent = Math.pow(Math.max(0, Math.cos(uC * Math.PI * 0.5)), 1.15);
        const ext = extF * peakLen * crescent;
        const x = (trRx * tuck + ext * 0.12) * sinT;
        const z = trCz + (trRz * tuck + 0.008 * Math.pow(Math.max(0, cosT), 1.1) + ext) * cosT;
        const y = yBand - 0.004 * cosT - ext * 0.14 + yOff * (0.35 + 0.65 * crescent);
        verts.push(x, y, z);
        deformWeights.push(0.0);
        const uTex = atlasMeta ? mapAtlasU(theta) : clamp(uCrownC + uC * uCrownHalf * 0.85, uCrownMin + 0.03, uCrownMax - 0.03);
        uvs.push(uTex, atlasMeta ? mapAtlasPanV(vP) : vP);
      }
    }
    for (let s = 0; s < bolsterLoop.length - 1; s++) {
      for (let j = 0; j < nxP; j++) {
        const a = peakStart + s * (nxP + 1) + j;
        const b = a + 1;
        const c = a + (nxP + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part C: Volumetric quilted & fur-lined earflaps + contoured rear nape guard (clears ears |x| <= 0.0873 m)
    const flapHalfThick = 0.0042;
    const flapLen = isMale ? 0.124 : 0.114;
    const napeDrop = isMale ? 0.044 : 0.040;
    const nyF = 12;
    const nxF = 28;
    // Flap+nape wrap starts neatly behind peak temples (0.38*PI -> -0.38*PI) so side junction stays flush
    const flapStartA = 0.38 * Math.PI;
    const flapSpanA = 2 * Math.PI - 2 * flapStartA; // 223.2 deg wrapping sides + back
    const buildEarflapSurface = (isInner) => {
      const startIdx = verts.length / 3;
      for (let i = 0; i <= nyF; i++) {
        const vf = i / nyF; // 0 = flush inside crown base, 1 = rounded bottom earflap tips
        const outerTransition = smoothstep(0.0, 0.22, vf);
        const radialBias = isInner ? -flapHalfThick : (0.0005 + (flapHalfThick - 0.0005) * outerTransition);
        // Lateral flare swells outward around ear helix (vf=0.25..0.55) to ~0.092 m (clears |x|_ear <= 0.0873 m), then tapers smoothly
        const earClear = Math.sin(clamp(vf / 0.72, 0, 1) * Math.PI) * 0.0065;
        const jawIn = vf > 0.55 ? ((vf - 0.55) / 0.45) * 0.011 : 0;
        const bottomRimRound = vf > 0.85 ? (isInner ? -0.0015 : +0.0015) * ((vf - 0.85) / 0.15) : 0;

        for (let j = 0; j <= nxF; j++) {
          const uj = j / nxF;
          // Sweep front cheek edge smoothly backward as it descends to meet cheek/jawline naturally
          const baseTheta = flapStartA + uj * flapSpanA;
          const frontSweptBack = uj < 0.20
            ? 0.07 * Math.PI * (1 - uj / 0.20) * vf
            : (uj > 0.80 ? -0.07 * Math.PI * ((uj - 0.80) / 0.20) * vf : 0);
          const theta = baseTheta + frontSweptBack;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const absSin = Math.abs(sinT);
          const backW = Math.max(0, -cosT);

          // Twin symmetrical rounded earflap lobes peaking over left/right ears (absSin ~ 1), rising smoothly into rear nape skirt
          const leftCenter = -0.54 * Math.PI;
          const rightCenter = 0.54 * Math.PI;
          const distSide = sinT >= 0 ? Math.abs(theta - rightCenter) : Math.abs((theta > Math.PI ? theta - 2 * Math.PI : theta) - leftCenter);
          const earLobeEnv = Math.pow(Math.max(0, Math.cos(clamp(distSide / (0.28 * Math.PI), 0, 1) * Math.PI * 0.5)), 1.35);
          const napeEnv = Math.pow(backW, 1.4);
          const localDropMax = Math.max(earLobeEnv * flapLen, napeEnv * napeDrop);
          // Smooth cheek corner curve descending cleanly from behind brow bolster
          const edgePinch = 1.0 - 0.92 * Math.pow(Math.max(0, 1 - uj / 0.14), 1.4) - 0.92 * Math.pow(Math.max(0, (uj - 0.86) / 0.14), 1.4);
          const yRoot = yBand + 0.002 - 0.014 * Math.pow(backW, 1.3);
          const y = yRoot - vf * localDropMax * clamp(edgePinch, 0.04, 1.0);

          const rxLocal = (trRx * 0.99) + earClear * absSin - jawIn * earLobeEnv + radialBias + bottomRimRound;
          const rzLocal = (trRz * 0.98) + earClear * 0.35 + radialBias;
          const x = rxLocal * sinT;
          const z = trCz + rzLocal * cosT + 0.006 * vf * earLobeEnv;

          verts.push(x, y, z);
          deformWeights.push(0.0);

          // Sample outer/inner earflap UVs strictly inside outer solid left/right earflap strips
          let uTex;
          let vTex;
          if (sinT < -0.22) {
            const uT = isInner ? (0.45 + 0.35 * (1 - vf)) : (0.25 + 0.45 * (1 - Math.abs(sinT)));
            uTex = clamp(uFlapMinL + (uFlapMaxL - uFlapMinL) * uT, uFlapMinL, uFlapMaxL);
            vTex = isInner ? clamp(0.24 - vf * 0.08, 0.12, 0.30) : clamp(0.40 - vf * 0.20 * earLobeEnv, 0.14, 0.42);
          } else if (sinT > 0.22) {
            const uT = isInner ? (0.55 - 0.35 * (1 - vf)) : (0.75 - 0.45 * (1 - Math.abs(sinT)));
            uTex = clamp(uFlapMinR + (uFlapMaxR - uFlapMinR) * uT, uFlapMinR, uFlapMaxR);
            vTex = isInner ? clamp(0.24 - vf * 0.08, 0.12, 0.30) : clamp(0.40 - vf * 0.20 * earLobeEnv, 0.14, 0.42);
          } else {
            if (isInner) {
              // Inner rear nape lining samples solid dark earflap strip rather than center chin gap
              uTex = clamp((uFlapMinL + uFlapMaxL) * 0.50, uFlapMinL, uFlapMaxL);
              vTex = clamp(0.24 - vf * 0.06, 0.12, 0.28);
            } else {
              uTex = clamp(uCrownC + sinT * uCrownHalf, uCrownMin + 0.04, uCrownMax - 0.04);
              vTex = clamp(0.62 - vf * 0.08, 0.50, 0.68);
            }
          }
          if (atlasMeta && !isInner) {
            uTex = mapAtlasU(theta);
            vTex = mapAtlasPanV(clamp(0.54 - vf * 0.44, 0.06, 0.58));
          }
          uvs.push(uTex, vTex);
        }
      }
      for (let i = 0; i < nyF; i++) {
        for (let j = 0; j < nxF; j++) {
          const a = startIdx + i * (nxF + 1) + j;
          const b = a + 1;
          const c = a + (nxF + 1);
          const d = c + 1;
          if (isInner) frontIndices.push(a, b, c, b, d, c);
          else frontIndices.push(a, c, b, b, c, d);
        }
      }
      return startIdx;
    };
    const outerFlapIdx = buildEarflapSurface(false);
    const innerFlapIdx = buildEarflapSurface(true);
    // Stitch closed volumetric bottom rim and front cheek vertical edges of earflaps
    const botOff = nyF * (nxF + 1);
    for (let j = 0; j < nxF; j++) {
      const o0 = outerFlapIdx + botOff + j;
      const o1 = o0 + 1;
      const n0 = innerFlapIdx + botOff + j;
      const n1 = n0 + 1;
      frontIndices.push(o0, n0, o1, o1, n0, n1);
    }
    for (let i = 0; i < nyF; i++) {
      // Right cheek front edge (j=0) & left cheek front edge (j=nxF)
      const rO0 = outerFlapIdx + i * (nxF + 1);
      const rO1 = rO0 + (nxF + 1);
      const rI0 = innerFlapIdx + i * (nxF + 1);
      const rI1 = rI0 + (nxF + 1);
      frontIndices.push(rO0, rO1, rI0, rI0, rO1, rI1);

      const lO0 = outerFlapIdx + i * (nxF + 1) + nxF;
      const lO1 = lO0 + (nxF + 1);
      const lI0 = innerFlapIdx + i * (nxF + 1) + nxF;
      const lI1 = lI0 + (nxF + 1);
      frontIndices.push(lO0, lI0, lO1, lO1, lI0, lI1);
    }
  } else if (kind === 'legionnaire') {
    // Dedicated Legionnaire / Wide-Brimmed Hiking Neck-Flap Sun Hat:
    // 1. Sport / hiking crown dome calibrated above retracted skull & hair, mapping cleanly across
    //    headband + mesh/cloth crown bands up to the upper crown panel while clamping inside opaque rows.
    // 2. Curved sun visor (compact cap visor for legionnaire caps, or wide-wrapping ~200 deg outdoor
    //    hiking sun brim for safari/hiking/boonie neck-flap hats) projecting seamlessly from the band.
    // 3. Long flowing pleated sun-shield cape wrapping sides & rear neck (~15 cm drop) clearing ears,
    //    sampling exterior bright cloth when a front view exposes a dark under-cape shadow cavity.
    const isWideBrimLegionnaire = hasUnicodeTerm(fullText, RE_HAT_HIKING_WIDE_BRIM);
    const lgCz = isMale ? 0.019 : 0.042;
    const lgRx = (isMale ? 0.0835 : 0.0805) + capOff * 0.35;
    const lgRz = (isMale ? 0.107 : 0.100) + capOff * 0.35;
    const yBand = isMale ? 1.696 : 1.608;
    const crownH = (isMale ? (isWideBrimLegionnaire ? 0.095 : 0.091) : (isWideBrimLegionnaire ? 0.089 : 0.085)) * crownHeightScale;

    const vCrownLo = clamp(headwearLayout?.vCrownLo ?? 0.60, 0.50, 0.72);
    const vCrownHi = clamp(headwearLayout?.vCrownHi ?? 0.92, vCrownLo + 0.14, 0.96);
    const vBrimLo = clamp(headwearLayout?.vBrimLo ?? 0.48, 0.35, 0.60);
    const vBrimHi = clamp(headwearLayout?.vBrimHi ?? 0.63, vBrimLo + 0.05, 0.70);
    const useBrightOuterCapeFromBrim = Boolean(headwearLayout?.hasDarkUnderCapeBottom);

    const [uC0, uC1] = sampleOpaqueUSpan(shellMask, clamp(vCrownLo + 0.30 * (vCrownHi - vCrownLo), 0.55, 0.85), 'full');
    const [uC0b, uC1b] = sampleOpaqueUSpan(shellMask, clamp(vCrownLo + 0.65 * (vCrownHi - vCrownLo), 0.62, 0.92), 'full');
    const uCrRaw0 = Math.max(uC0, uC0b);
    const uCrRaw1 = Math.min(uC1, uC1b);
    const crownSpanOk = (uCrRaw1 - uCrRaw0) > 0.16;
    const uCrownRawMin = crownSpanOk ? uCrRaw0 : uC0;
    const uCrownRawMax = crownSpanOk ? uCrRaw1 : uC1;
    const crownInset = Math.max(0.03, (uCrownRawMax - uCrownRawMin) * 0.14);
    const uCrownMin = clamp(uCrownRawMin + crownInset, 0.06, 0.88);
    const uCrownMax = clamp(uCrownRawMax - crownInset, uCrownMin + 0.08, 0.94);
    const uCrownC = (uCrownMin + uCrownMax) * 0.5;
    const uCrownHalf = (uCrownMax - uCrownMin) * 0.5;

    const [uM0, uM1] = sampleOpaqueUSpan(shellMask, (vBrimLo + vBrimHi) * 0.5, 'full');
    let uVisorMin = clamp(uCrownC - uCrownHalf * 0.72, 0.08, 0.84);
    let uVisorMax = clamp(uCrownC + uCrownHalf * 0.72, uVisorMin + 0.08, 0.92);
    if (uCrownRawMin - uM0 > 0.10) {
      // Sideways profile with visor extending left
      uVisorMin = clamp(uM0 + 0.05, 0.05, uCrownRawMin);
      uVisorMax = clamp(Math.max(uVisorMin + 0.10, uCrownRawMin + 0.05), uVisorMin + 0.08, 0.55);
    } else if (uM1 - uCrownRawMax > 0.10) {
      // Sideways profile with visor extending right
      uVisorMax = clamp(uM1 - 0.05, uCrownRawMax, 0.95);
      uVisorMin = clamp(Math.min(uVisorMax - 0.10, uCrownRawMax - 0.05), 0.45, uVisorMax - 0.08);
    }
    const uVisorC = (uVisorMin + uVisorMax) * 0.5;
    const uVisorHalf = (uVisorMax - uVisorMin) * 0.5;

    const [uB0, uB1] = sampleOpaqueUSpan(shellMask, 0.22, 'full');
    const [uB0b, uB1b] = sampleOpaqueUSpan(shellMask, 0.36, 'full');
    const uCpRaw0 = Math.max(uB0, uB0b);
    const uCpRaw1 = Math.min(uB1, uB1b);
    const capeSpanOk = (uCpRaw1 - uCpRaw0) > 0.14;
    const uCapeRawMin = capeSpanOk ? uCpRaw0 : uB0;
    const uCapeRawMax = capeSpanOk ? uCpRaw1 : uB1;
    const capeInset = Math.max(0.03, (uCapeRawMax - uCapeRawMin) * 0.16);
    const uCapeMin = clamp(uCapeRawMin + capeInset, 0.06, 0.88);
    const uCapeMax = clamp(uCapeRawMax - capeInset, uCapeMin + 0.08, 0.94);

    // Part A: Crown dome
    const nyC = 14;
    const nxC = 32;
    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const domeH = isWideBrimLegionnaire
        ? Math.pow(sinV, 0.76) * crownH
        : Math.pow(sinV, 0.84) * crownH;
      const rxRing = v === 1 ? 0 : lgRx * (1 - 0.04 * v) * Math.pow(cosV, isWideBrimLegionnaire ? 0.72 : 0.78);
      const rzRing = v === 1 ? 0 : lgRz * Math.pow(cosV, isWideBrimLegionnaire ? 0.70 : 0.76);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const yRimTilt = (-0.002 * frontW - 0.008 * frontW * frontW - 0.006 * backW) * (1 - v);
        const browClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) * (1 - smoothstep(0, 0.35, v)) : 0;
        const x = (rxRing + browClear) * sinT;
        const z = lgCz + (rzRing + browClear) * cosT;
        const y = yBand + domeH + yRimTilt;

        verts.push(x, y, z);
        deformWeights.push(0.0);
        let uTex;
        let vTex;
        if (atlasMeta) {
          vTex = mapAtlasCrownV(clamp(vCrownLo + v * (vCrownHi - vCrownLo) - 0.015 * cosT * (1 - v), vCrownLo, vCrownHi), v);
          uTex = mapAtlasU(theta);
        } else {
          const uSpread = uCrownHalf * (1 - 0.75 * smoothstep(0.55, 1.0, v));
          vTex = clamp(vCrownLo + v * (vCrownHi - vCrownLo) - 0.02 * cosT * (1 - v), vCrownLo, vCrownHi);
          uTex = clampUVToOpaqueRow(clamp(uCrownC + uSpread * sinT, uCrownMin, uCrownMax), vTex, 0.03);
        }
        uvs.push(uTex, vTex);
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part B: Stiff curved sun visor (compact cap peak or wide-brimmed hiking sun brim; folds to compact visor under raised hood)
    const effectiveWideBrim = isWideBrimLegionnaire && !hasHoodOn;
    const visorStart = verts.length / 3;
    const nxV = effectiveWideBrim ? 36 : 26;
    const visorLen = (effectiveWideBrim ? (isMale ? 0.078 : 0.072) : (isMale ? 0.068 : 0.062))
      * (effectiveWideBrim ? clamp(brimRadiusScale, 0.80, 1.38) : 1.0);
    const vThetaMax = effectiveWideBrim ? (0.72 * Math.PI) : (0.35 * Math.PI);
    const lgVisorStations = [
      [-0.08,  1.0, 0.02],
      [ 0.00,  0.4, 0.08],
      [ 0.35,  1.0, 0.36],
      [ 0.72,  1.0, 0.68],
      [ 0.97,  0.75, 0.92],
      [ 1.00,  0.00, 0.96],
      [ 0.97, -0.75, 0.92],
      [ 0.65, -1.0, 0.62],
      [ 0.25, -1.0, 0.26],
      [-0.08, -1.0, 0.02],
    ];
    for (let s = 0; s < lgVisorStations.length; s++) {
      const [radFrac, sideY, vUv] = lgVisorStations[s];
      const vExt = Math.max(0, radFrac);
      const tuckScale = radFrac < 0 ? (1 + radFrac * 0.70) : 1.0;
      for (let j = 0; j <= nxV; j++) {
        const u = j / nxV;
        const theta = -vThetaMax + u * (2 * vThetaMax);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const edgeFade = Math.sin(u * Math.PI);
        const sideBrimTaper = effectiveWideBrim ? Math.pow(edgeFade, 0.42) : Math.pow(edgeFade, 1.25);
        const yRoot = yBand - 0.002 * cosT - 0.008 * cosT * cosT;
        const rootClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) : 0;
        const extendR = vExt * visorLen * sideBrimTaper;
        const archDrop = vExt * edgeFade * (effectiveWideBrim ? (0.015 + 0.005 * (1 - edgeFade)) : (0.012 + 0.004 * (1 - edgeFade)));
        const halfThick = 0.0014 * edgeFade * (1 - 0.20 * vExt);
        const tuckLift = radFrac < 0 ? 0.0042 * edgeFade : (radFrac === 0 && sideY > 0 ? 0.0012 * edgeFade : 0);
        const radialScaleX = effectiveWideBrim ? ((lgRx + rootClear) * tuckScale + extendR * 0.92) : ((lgRx + rootClear) * tuckScale + extendR * 0.09);
        const x = radialScaleX * sinT;
        const z = lgCz + ((lgRz + rootClear) * tuckScale + extendR) * cosT;
        const y = yRoot - archDrop + sideY * halfThick + tuckLift;
        verts.push(x, y, z);
        deformWeights.push(0.0);
        const vTex = atlasMeta
          ? mapAtlasPanV(clamp(vBrimHi - vUv * (vBrimHi - vBrimLo), vBrimLo, vBrimHi))
          : clamp(vBrimHi - vUv * (vBrimHi - vBrimLo), vBrimLo, vBrimHi);
        const uTex = atlasMeta
          ? mapAtlasU(theta)
          : clampUVToOpaqueRow(clamp(uVisorC + (u - 0.5) * 2 * uVisorHalf, uVisorMin, uVisorMax), vTex, 0.03);
        uvs.push(uTex, vTex);
      }
    }
    for (let s = 0; s < lgVisorStations.length - 1; s++) {
      for (let j = 0; j < nxV; j++) {
        const a = visorStart + s * (nxV + 1) + j;
        const b = a + 1;
        const c = a + (nxV + 1);
        const d = c + 1;
        frontIndices.push(a, c, b, b, c, d);
      }
    }

    // Part C: Long flowing pleated Legionnaire / Hiking sun cape covering ears, nape & upper back neck
    // (suppressed under raised hood so rear cape tucks cleanly inside the hoodie collar without bleeding)
    if (!hasHoodOn) {
      const capeHalfThick = 0.0014;
      const capeLen = isWideBrimLegionnaire ? (isMale ? 0.154 : 0.144) : (isMale ? 0.148 : 0.138);
      const nyK = 14;
      const nxK = 30;
      const capeStartA = isWideBrimLegionnaire ? 0.48 * Math.PI : 0.42 * Math.PI; // begins seamlessly beneath rear brim edges
      const capeSpanA = 2 * Math.PI - 2 * capeStartA; // wrapping sides & rear neck
      const buildSunCapeSurface = (isInner) => {
        const startIdx = verts.length / 3;
        for (let i = 0; i <= nyK; i++) {
          const vk = i / nyK; // 0 = tucked neatly into crown band, 1 = flowing hem above trapezius
          const outerFade = smoothstep(0.0, 0.18, vk);
          const rBias = isInner ? -capeHalfThick : (0.0004 + (capeHalfThick - 0.0004) * outerFade);
          // Clear avatar ear helix (|x| <= 0.0873 at vk ~ 0.15..0.55) and flare loosely down behind neck
          const earClear = Math.sin(clamp(vk / 0.70, 0, 1) * Math.PI) * 0.0085 + 0.006 * vk;
          const backDrapeFlare = 0.018 * Math.pow(vk, 1.1);

          for (let j = 0; j <= nxK; j++) {
            const uj = j / nxK;
            const baseTheta = capeStartA + uj * capeSpanA;
            // Front cheek edges taper slightly backward as they drop so jaw/face stay open
            const frontCurveBack = uj < 0.16
              ? 0.08 * Math.PI * (1 - uj / 0.16) * vk
              : (uj > 0.84 ? -0.08 * Math.PI * ((uj - 0.84) / 0.16) * vk : 0);
            const theta = baseTheta + frontCurveBack;
            const sinT = Math.sin(theta);
            const cosT = Math.cos(theta);
            const absSin = Math.abs(sinT);
            const backW = Math.max(0, -cosT);

            // Full length across ears & rear neck, softly rounded up only at very front corners
            const sideBevel = 1.0 - 0.24 * Math.pow(Math.max(0, 1 - uj / 0.14), 1.4) - 0.24 * Math.pow(Math.max(0, (uj - 0.86) / 0.14), 1.4);
            const pleatRipple = Math.sin((uj - 0.5) * Math.PI * 5.0) * 0.0038 * Math.pow(vk, 1.25) * (0.4 + 0.6 * backW);
            const yRoot = yBand + 0.002 - 0.006 * backW;
            const y = yRoot - vk * capeLen * sideBevel;

            const rxLocal = lgRx * 0.99 + earClear * absSin + 0.005 * vk + rBias + pleatRipple * 0.6;
            const rzLocal = lgRz * 0.99 + earClear * 0.30 + backDrapeFlare * backW + rBias;
            const x = rxLocal * sinT;
            const z = lgCz + rzLocal * cosT - backDrapeFlare * backW * 0.45 - pleatRipple * backW;

            verts.push(x, y, z);
            deformWeights.push(0.0);

            let vTex;
            let uTex;
            if (atlasMeta) {
              if (!isInner) {
                // Exterior cape wraps 360 around sides (+X / -X) and rear (-Z) drawing directly from real side/back views
                vTex = mapAtlasPanV(clamp(0.46 - vk * 0.41, 0.04, 0.48));
                uTex = mapAtlasU(theta);
              } else {
                // Inner facing surface under brim samples shaded interior or dark front-bottom region
                vTex = mapAtlasPanV(clamp(0.42 - vk * 0.28, 0.12, 0.45));
                uTex = clamp(uCapeMin + (uCapeMax - uCapeMin) * uj, 0.40, 0.60);
              }
            } else if (!isInner && useBrightOuterCapeFromBrim) {
              vTex = clamp(vBrimHi - vk * (vBrimHi - vBrimLo), vBrimLo, vBrimHi);
              uTex = clampUVToOpaqueRow(clamp(uVisorC + (uj - 0.5) * 1.6 * uVisorHalf, uVisorMin, uVisorMax), vTex, 0.03);
            } else {
              vTex = clamp(0.42 - vk * 0.28, 0.12, 0.45);
              uTex = clampUVToOpaqueRow(clamp(uCapeMin + (uCapeMax - uCapeMin) * uj, uCapeMin, uCapeMax), vTex, 0.03);
            }
            uvs.push(uTex, vTex);
          }
        }
        for (let i = 0; i < nyK; i++) {
          for (let j = 0; j < nxK; j++) {
            const a = startIdx + i * (nxK + 1) + j;
            const b = a + 1;
            const c = a + (nxK + 1);
            const d = c + 1;
            if (isInner) frontIndices.push(a, b, c, b, d, c);
            else frontIndices.push(a, c, b, b, c, d);
          }
        }
        return startIdx;
      };
      const outerCapeIdx = buildSunCapeSurface(false);
      const innerCapeIdx = buildSunCapeSurface(true);
      const capeBotOff = nyK * (nxK + 1);
      for (let j = 0; j < nxK; j++) {
        const o0 = outerCapeIdx + capeBotOff + j;
        const o1 = o0 + 1;
        const n0 = innerCapeIdx + capeBotOff + j;
        const n1 = n0 + 1;
        frontIndices.push(o0, n0, o1, o1, n0, n1);
      }
      for (let i = 0; i < nyK; i++) {
        const rO0 = outerCapeIdx + i * (nxK + 1);
        const rO1 = rO0 + (nxK + 1);
        const rI0 = innerCapeIdx + i * (nxK + 1);
        const rI1 = rI0 + (nxK + 1);
        frontIndices.push(rO0, rO1, rI0, rI0, rO1, rI1);

        const lO0 = outerCapeIdx + i * (nxK + 1) + nxK;
        const lO1 = lO0 + (nxK + 1);
        const lI0 = innerCapeIdx + i * (nxK + 1) + nxK;
        const lI1 = lI0 + (nxK + 1);
        frontIndices.push(lO0, lI0, lO1, lO1, lI0, lI1);
      }
    }
  } else if (kind === 'beret') {
    const nyC = 12;
    const nxC = 28;
    const yBandBot = yBrim - 0.006;
    const yCrownTop = yBrim + 0.088 * crownHeightScale;
    for (let i = 0; i <= nyC; i++) {
      const v = i / nyC;
      // Soft mushroom disk bulging out at v=0.45 and closing cleanly to 0 at apex (compressed snugly under raised hood)
      const bulgeGain = hasHoodOn ? 0.04 : 0.42;
      const lowerFlare = hasHoodOn ? 0.05 : 0.40;
      const rScale = v === 1
        ? 0
        : v < 0.22
          ? 0.98 + v * lowerFlare
          : (0.98 + Math.sin(clamp((v - 0.15) / 0.85, 0, 1) * Math.PI * 0.82) * bulgeGain) *
            Math.pow(Math.cos(clamp((v - 0.55) / 0.45, 0, 1) * Math.PI * 0.5), 0.72);
      const y = yBandBot + Math.sin(clamp(v, 0, 1) * Math.PI * 0.5) * (yCrownTop - yBandBot);
      const driftX = hasHoodOn ? 0 : v * 0.014;
      const driftZ = hasHoodOn ? 0 : -v * 0.012;
      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const x = driftX + rxBase * rScale * Math.sin(theta);
        const z = cz + driftZ + rzBase * rScale * Math.cos(theta);
        const tiltY = (-0.012 * Math.cos(theta) + 0.008 * Math.sin(theta) * v) * (1 - v * 0.6);
        verts.push(x, y + tiltY, z);
        deformWeights.push(0.0);
        uvs.push(
          atlasMeta ? mapAtlasU(theta) : clamp(0.5 + 0.42 * Math.sin(theta) * (1 - v * 0.4), 0.04, 0.96),
          atlasMeta ? mapAtlasCrownV(clamp(0.18 + v * 0.72, 0.15, 0.92), v) : clamp(0.15 + v * 0.78, 0.04, 0.96)
        );
      }
    }
    for (let i = 0; i < nyC; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxC) * 2 * Math.PI;
        if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }
  } else if (kind === 'bandana') {
    // Dedicated Tied Crown Bandana / Do-Rag:
    // 1. Snug skull-hugging full-crown wrap clearing retracted skull & forehead completely
    //    (zero bald scalp poke-through, zero oversized tire gap, strictly above eyes).
    // 2. Subtle folded forehead band ridge + radial gather folds converging at the occiput.
    // 3. Sculpted 3D rear knot, central triangular nape drape flap, and twin tapered tied tails.
    // 4. All vertices in Group 0 with UVs strictly clamped inside opaque paisley/fabric rows.
    const bdCz = isMale ? 0.021 : 0.044;
    const bdRx = isMale ? 0.0845 : 0.0820;
    const bdRz = isMale ? 0.1100 : 0.1015;
    const yBand = isMale ? 1.695 : 1.606;
    const crownH = isMale ? 0.098 : 0.088;

    const bdSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vBdBot = clamp(maskInfo.vCrownBot + 0.18 * bdSpan, 0.22, 0.48);
    const vBdTop = clamp(maskInfo.vCrownTop - 0.06 * bdSpan, 0.62, 0.90);
    const [uMinBdMid, uMaxBdMid] = sampleOpaqueUSpan(shellMask, (vBdBot + vBdTop) * 0.5, 'full');
    const [uMinBdTop, uMaxBdTop] = sampleOpaqueUSpan(shellMask, clamp(vBdTop - 0.06, 0.28, 0.88), 'full');
    const uSafeMin = Math.max(uMinBdMid, uMinBdTop) + 0.03;
    const uSafeMax = Math.min(uMaxBdMid, uMaxBdTop) - 0.03;
    const uBdCenter = uSafeMax - uSafeMin > 0.20 ? (uSafeMin + uSafeMax) * 0.5 : 0.5;
    const uBdHalf = uSafeMax - uSafeMin > 0.20 ? Math.min(0.32, (uSafeMax - uSafeMin) * 0.42) : 0.26;
    const sampleBdUV = (uNorm, vNorm) => {
      const vTex = clamp(vBdBot + clamp(vNorm, 0, 1) * (vBdTop - vBdBot), vBdBot, vBdTop);
      const uTex = clampUVToOpaqueRow(clamp(uBdCenter + clamp(uNorm, -1, 1) * uBdHalf, 0.08, 0.92), vTex, 0.055);
      return [uTex, vTex];
    };
    const uTriWrap = (th) => (Math.abs(th) <= Math.PI * 0.5
      ? th / (Math.PI * 0.5)
      : (th > 0 ? 2 - th / (Math.PI * 0.5) : -2 - th / (Math.PI * 0.5)));

    // Part 1: Full-crown dome + inward-tucked lower hem lip
    const nyC = 18;
    const nxC = 36;
    const totalRings = nyC + 2; // ring 0 = inner hem lip, rings 1..nyC+1 = outer lower rim..apex
    const domeStartIdx = verts.length / 3;
    for (let ring = 0; ring <= totalRings - 1; ring++) {
      const isInnerLip = ring === 0;
      const v = isInnerLip ? 0 : (ring - 1) / nyC;
      const sinV = Math.sin(v * Math.PI * 0.5);
      const cosV = Math.cos(v * Math.PI * 0.5);
      const domeH = Math.pow(sinV, 0.82) * crownH;
      const radScaleX = v === 1 ? 0 : (1.0 - 0.03 * v) * Math.pow(cosV, 0.78);
      const radScaleZ = v === 1 ? 0 : Math.pow(cosV, 0.74);

      for (let j = 0; j <= nxC; j++) {
        const theta = -Math.PI + (j / nxC) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const foldSwell = isInnerLip
          ? -0.0040
          : Math.sin(clamp(v / 0.28, 0, 1) * Math.PI) * 0.0026 * (0.65 + 0.35 * frontW);
        const gatherWave = v === 1
          ? 0
          : 0.0018 * Math.sin(theta * 14) * smoothstep(-0.35, -0.95, cosT) * (1 - smoothstep(0.0, 0.58, v));
        const browClear = cosT > 0.20 ? 0.0028 * smoothstep(0.20, 0.85, cosT) * (1 - smoothstep(0.0, 0.35, v)) : 0;
        const backTuck = hasHoodOn ? (1 - smoothstep(-0.35, 0.25, cosT)) : 0;
        const rx = v === 1 ? 0 : (bdRx + foldSwell + gatherWave + browClear - 0.006 * backTuck) * radScaleX;
        const rz = v === 1 ? 0 : (bdRz + foldSwell + gatherWave + browClear - 0.010 * backTuck) * radScaleZ;
        const yRimTilt = (0.003 * frontW - 0.028 * Math.pow(backW, 1.35) * (1 - 0.35 * backTuck)) * (1 - v);
        const lipDy = isInnerLip ? 0.0025 : 0;

        verts.push(rx * sinT, yBand + domeH + yRimTilt + lipDy, bdCz + rz * cosT);
        deformWeights.push(0.0);
        const [uT, vT] = sampleBdUV(uTriWrap(theta) * (1 - 0.65 * v), 0.10 + v * 0.86);
        uvs.push(uT, vT);
      }
    }
    for (let i = 0; i < totalRings - 1; i++) {
      for (let j = 0; j < nxC; j++) {
        const a = domeStartIdx + i * (nxC + 1) + j;
        const b = a + 1;
        const c = a + (nxC + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }
    }

    if (!hasHoodOn) {
      // Part 2: Sculpted 3D Rear Occiput Knot
      const knotY = yBand - 0.026;
      const knotZ = bdCz - bdRz - 0.007;
      const knotStartIdx = verts.length / 3;
      const nyK = 10;
      const nxK = 16;
      for (let i = 0; i <= nyK; i++) {
        const phi = -Math.PI * 0.5 + (i / nyK) * Math.PI;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        for (let j = 0; j <= nxK; j++) {
          const th = -Math.PI + (j / nxK) * 2 * Math.PI;
          const pinch = 1.0 - 0.14 * Math.exp(-Math.pow(Math.sin(th) / 0.25, 2)) * cosP;
          const x = 0.017 * pinch * cosP * Math.sin(th);
          const y = knotY + 0.013 * pinch * sinP;
          const z = knotZ + 0.014 * cosP * Math.cos(th);
          verts.push(x, y, z);
          deformWeights.push(0.0);
          const [uT, vT] = sampleBdUV(0.28 * Math.sin(th) * cosP, 0.35 + 0.30 * sinP);
          uvs.push(uT, vT);
        }
      }
      for (let i = 0; i < nyK; i++) {
        for (let j = 0; j < nxK; j++) {
          const a = knotStartIdx + i * (nxK + 1) + j;
          const b = a + 1;
          const c = a + (nxK + 1);
          const d = c + 1;
          frontIndices.push(a, b, c, b, d, c);
        }
      }

      // Part 3: Central Triangular Rear Drape Flap behind nape
      const flapLen = isMale ? 0.056 : 0.050;
      const flapNy = 8;
      const flapNx = 10;
      const pushFlapSheet = (zOff, flip) => {
        const startIdx = verts.length / 3;
        for (let i = 0; i <= flapNy; i++) {
          const vf = i / flapNy; // 0 = under knot, 1 = tapered lower V-tip
          const halfW = 0.048 * (1 - vf * 0.86) + 0.005 * Math.sin(vf * Math.PI);
          const zDrape = knotZ + 0.003 - 0.010 * Math.sin(vf * Math.PI * 0.65) + zOff;
          const yDrape = knotY + 0.004 - vf * flapLen;
          for (let j = 0; j <= flapNx; j++) {
            const uf = (j / flapNx - 0.5) * 2; // -1..1
            const foldZ = 0.0022 * Math.cos(uf * Math.PI * 1.5) * (1 - 0.4 * vf);
            verts.push(uf * halfW, yDrape, zDrape + foldZ);
            deformWeights.push(0.0);
            const [uT, vT] = sampleBdUV(uf * 0.52 * (1 - vf * 0.55), 0.58 - vf * 0.44);
            uvs.push(uT, vT);
          }
        }
        for (let i = 0; i < flapNy; i++) {
          for (let j = 0; j < flapNx; j++) {
            const a = startIdx + i * (flapNx + 1) + j;
            const b = a + 1;
            const c = a + (flapNx + 1);
            const d = c + 1;
            if (!flip) frontIndices.push(a, c, b, b, c, d);
            else frontIndices.push(a, b, c, b, d, c);
          }
        }
      };
      pushFlapSheet(0.0011, false);
      pushFlapSheet(-0.0011, true);

      // Part 4: Two Tapered Tied Fabric Tails curving outward and downward from rear knot
      const tailLen = isMale ? 0.088 : 0.078;
      const tailNy = 9;
      const tailNx = 8;
      for (const sideSign of [-1, 1]) {
        const tailStart = verts.length / 3;
        for (let i = 0; i <= tailNy; i++) {
          const vt = i / tailNy; // 0 = knot root, 1 = tapered tail tip
          const cxT = sideSign * (0.010 + 0.036 * Math.sin(vt * Math.PI * 0.72));
          const cyT = knotY - 0.004 - vt * tailLen;
          const czT = knotZ - 0.006 - 0.014 * Math.sin(vt * Math.PI * 0.85);
          const halfW = 0.014 * Math.sin(clamp(vt + 0.18, 0.18, 1.0) * Math.PI * 0.85) + 0.003 * (1 - vt);
          const halfTh = 0.0028 * (1 - 0.65 * vt);
          for (let j = 0; j <= tailNx; j++) {
            const th = -Math.PI + (j / tailNx) * 2 * Math.PI;
            const x = cxT + halfW * Math.cos(th);
            const y = cyT + halfTh * Math.sin(th) * 0.3;
            const z = czT + halfTh * Math.sin(th);
            verts.push(x, y, z);
            deformWeights.push(0.0);
            const [uT, vT] = sampleBdUV(sideSign * 0.25 + 0.14 * Math.cos(th), 0.70 - vt * 0.52);
            uvs.push(uT, vT);
          }
        }
        for (let i = 0; i < tailNy; i++) {
          for (let j = 0; j < tailNx; j++) {
            const a = tailStart + i * (tailNx + 1) + j;
            const b = a + 1;
            const c = a + (tailNx + 1);
            const d = c + 1;
            frontIndices.push(a, b, c, b, d, c);
          }
        }
      }
    }
  } else if (kind === 'headband') {
    // Dedicated Open-Crown Folded Forehead Headband:
    // Leaves 100% of top avatar hair visible (NO crown dome) while hugging the un-retracted
    // forehead, temples, and occiput above the eyebrows/ears with a compact rear knot & short tails.
    const hbCz = isMale ? 0.020 : 0.044;
    const hbRx = isMale ? 0.0838 : 0.0815;
    const hbRz = isMale ? 0.1095 : 0.1015;
    const yFrontCenter = isMale ? 1.708 : 1.618;
    const bandHalfH = isMale ? 0.021 : 0.019;
    const bandThick = 0.0028;

    const hbSpan = Math.max(0.20, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vHbBot = clamp(maskInfo.vCrownBot + 0.16 * hbSpan, 0.20, 0.48);
    const vHbTop = clamp(maskInfo.vCrownTop - 0.10 * hbSpan, 0.60, 0.88);
    const uHbTriWrap = (th) => (Math.abs(th) <= Math.PI * 0.5
      ? th / (Math.PI * 0.5)
      : (th > 0 ? 2 - th / (Math.PI * 0.5) : -2 - th / (Math.PI * 0.5)));
    const sampleHbUV = (uNorm, vNorm) => {
      const vTex = clamp(vHbBot + clamp(vNorm, 0, 1) * (vHbTop - vHbBot), vHbBot, vHbTop);
      const [uMinR, uMaxR] = sampleOpaqueUSpan(shellMask, vTex, 'full');
      const uC = (uMinR + uMaxR) * 0.5;
      const uHalf = Math.min(0.32, Math.max(0.12, (uMaxR - uMinR) * 0.42));
      const uTex = clampUVToOpaqueRow(clamp(uC + clamp(uNorm, -1, 1) * uHalf, 0.08, 0.92), vTex, 0.055);
      return [uTex, vTex];
    };

    // Closed cross-section profile around headband circumference:
    // stations follow outer bottom -> outer pleat -> outer top -> inner top -> inner bottom
    const stations = [
      { vH: 0.00, rOff: 0.0000, vTex: 0.08 },
      { vH: 0.25, rOff: bandThick + 0.0010, vTex: 0.28 },
      { vH: 0.50, rOff: bandThick + 0.0002, vTex: 0.50 },
      { vH: 0.75, rOff: bandThick + 0.0010, vTex: 0.72 },
      { vH: 1.00, rOff: 0.0000, vTex: 0.92 },
      { vH: 0.85, rOff: -0.0012, vTex: 0.78 },
      { vH: 0.15, rOff: -0.0012, vTex: 0.22 },
      { vH: 0.00, rOff: 0.0000, vTex: 0.08 },
    ];
    const nxH = 36;
    const stripStart = verts.length / 3;
    for (let sIdx = 0; sIdx < stations.length; sIdx++) {
      const st = stations[sIdx];
      const yOff = (st.vH - 0.5) * 2 * bandHalfH;
      for (let j = 0; j <= nxH; j++) {
        const theta = -Math.PI + (j / nxH) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const backW = Math.max(0, -cosT);
        const ySlant = -0.026 * Math.pow(backW, 1.25);
        const archOverEar = 0.003 * Math.exp(-Math.pow(cosT / 0.35, 2)) * (st.vH < 0.3 ? 1 : 0);
        const backTuck = hasHoodOn ? (1 - smoothstep(-0.45, 0.15, cosT)) : 0;
        const rx = hbRx + st.rOff - 0.006 * backTuck;
        const rz = hbRz + st.rOff - 0.006 * backTuck;
        verts.push(rx * sinT, yFrontCenter + ySlant + archOverEar + yOff, hbCz + rz * cosT);
        deformWeights.push(0.0);
        const [uT, vT] = sampleHbUV(uHbTriWrap(theta) * 0.90, st.vTex);
        uvs.push(uT, vT);
      }
    }
    for (let i = 0; i < stations.length - 1; i++) {
      for (let j = 0; j < nxH; j++) {
        const a = stripStart + i * (nxH + 1) + j;
        const b = a + 1;
        const c = a + (nxH + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }
    }

    if (!hasHoodOn) {
      // Compact 3D rear knot & short tails behind occiput hair
      const hbKnotY = yFrontCenter - 0.026;
      const hbKnotZ = hbCz - hbRz - bandThick - 0.005;
      const hbKnotStart = verts.length / 3;
      const nyK = 8;
      const nxK = 14;
      for (let i = 0; i <= nyK; i++) {
        const phi = -Math.PI * 0.5 + (i / nyK) * Math.PI;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        for (let j = 0; j <= nxK; j++) {
          const th = -Math.PI + (j / nxK) * 2 * Math.PI;
          const pinch = 1.0 - 0.12 * Math.exp(-Math.pow(Math.sin(th) / 0.25, 2)) * cosP;
          verts.push(
            0.015 * pinch * cosP * Math.sin(th),
            hbKnotY + 0.012 * pinch * sinP,
            hbKnotZ + 0.013 * cosP * Math.cos(th),
          );
          deformWeights.push(0.0);
          const [uT, vT] = sampleHbUV(0.28 * Math.sin(th) * cosP, 0.45 + 0.30 * sinP);
          uvs.push(uT, vT);
        }
      }
      for (let i = 0; i < nyK; i++) {
        for (let j = 0; j < nxK; j++) {
          const a = hbKnotStart + i * (nxK + 1) + j;
          const b = a + 1;
          const c = a + (nxK + 1);
          const d = c + 1;
          frontIndices.push(a, b, c, b, d, c);
        }
      }

      const tailLen = isMale ? 0.068 : 0.060;
      const tailNy = 7;
      const tailNx = 8;
      for (const sideSign of [-1, 1]) {
        const tailStart = verts.length / 3;
        for (let i = 0; i <= tailNy; i++) {
          const vt = i / tailNy;
          const cxT = sideSign * (0.008 + 0.028 * Math.sin(vt * Math.PI * 0.72));
          const cyT = hbKnotY - 0.003 - vt * tailLen;
          const czT = hbKnotZ - 0.004 - 0.010 * Math.sin(vt * Math.PI * 0.85);
          const halfW = 0.011 * Math.sin(clamp(vt + 0.20, 0.20, 1.0) * Math.PI * 0.85) + 0.003 * (1 - vt);
          const halfTh = 0.0024 * (1 - 0.65 * vt);
          for (let j = 0; j <= tailNx; j++) {
            const th = -Math.PI + (j / tailNx) * 2 * Math.PI;
            verts.push(cxT + halfW * Math.cos(th), cyT + halfTh * Math.sin(th) * 0.3, czT + halfTh * Math.sin(th));
            deformWeights.push(0.0);
            const [uT, vT] = sampleHbUV(sideSign * 0.22 + 0.14 * Math.cos(th), 0.70 - vt * 0.48);
            uvs.push(uT, vT);
          }
        }
        for (let i = 0; i < tailNy; i++) {
          for (let j = 0; j < tailNx; j++) {
            const a = tailStart + i * (tailNx + 1) + j;
            const b = a + 1;
            const c = a + (tailNx + 1);
            const d = c + 1;
            frontIndices.push(a, b, c, b, d, c);
          }
        }
      }
    }
  } else {
    // 1. Crown Dome (shared with type-specific height, cuff, or crease shaping)
    const nyCrown = (kind === 'baseball_cap' || kind === 'beanie') ? 16 : 11;
    const nxCrown = (kind === 'baseball_cap' || kind === 'beanie') ? 32 : 28;
    const crownH =
      kind === 'headscarf' ? (isMale ? 0.104 : 0.096) * crownHeightScale :
      isKippah ? 0.036 :
      kind === 'beanie' ? (isMale ? 0.102 : 0.095) * crownHeightScale :
      kind === 'cowboy' ? 0.112 * crownHeightScale :
      kind === 'fedora' ? 0.098 * crownHeightScale :
      kind === 'baseball_cap' ? (isMale ? 0.092 : 0.086) * crownHeightScale : 0.095 * crownHeightScale;
    const yBaseStart = kind === 'headscarf' ? (yBrim - 0.012) : yBrim;

    const beanieCrownSpan = Math.max(0.24, maskInfo.vCrownTop - maskInfo.vCrownBot);
    const vBeanieLo = maskInfo.vCrownBot;
    const vBeanieHi = maskInfo.vCrownTop;
    const [uBMinMid, uBMaxMid] = sampleOpaqueUSpan(shellMask, vBeanieLo + 0.25 * beanieCrownSpan, 'full');
    const [uBMinTop, uBMaxTop] = sampleOpaqueUSpan(shellMask, vBeanieLo + 0.65 * beanieCrownSpan, 'full');
    const uBSafeMin = Math.max(uBMinMid, uBMinTop) + 0.03;
    const uBSafeMax = Math.min(uBMaxMid, uBMaxTop) - 0.03;
    const uBeanieMin = uBSafeMax - uBSafeMin > 0.22 ? uBSafeMin : 0.18;
    const uBeanieMax = uBSafeMax - uBSafeMin > 0.22 ? uBSafeMax : 0.82;
    const uBeanieC = (uBeanieMin + uBeanieMax) * 0.5;
    const uBeanieHalf = Math.min(0.32, Math.max(0.14, (uBeanieMax - uBeanieMin) * 0.45));

    for (let i = 0; i <= nyCrown; i++) {
      const v = i / nyCrown; // 0 = brim band, 1 = apex
      let domeH = Math.sin(v * Math.PI * 0.5) * crownH;
      let radialScaleX = v === 1 ? 0 : Math.cos(v * Math.PI * 0.5);
      let radialScaleZ = radialScaleX;
      if (kind === 'baseball_cap') {
        // Tailored oval skull fit wrapping occiput cleanly without pinching upper corners
        radialScaleX = v === 1 ? 0 : (1 - 0.04 * v) * Math.pow(Math.cos(v * Math.PI * 0.5), 0.80);
        radialScaleZ = v === 1 ? 0 : Math.pow(Math.cos(v * Math.PI * 0.5), 0.76);
        domeH = Math.pow(Math.sin(v * Math.PI * 0.5), 0.88) * crownH;
      } else if (kind === 'fedora' || kind === 'cowboy') {
        radialScaleX = v === 1 ? 0 : (v < 0.78 ? (1.0 - v * 0.14) : (1.0 - 0.78 * 0.14) * Math.cos(((v - 0.78) / 0.22) * Math.PI * 0.5));
        radialScaleZ = radialScaleX;
        domeH = Math.min(1, v / 0.85) * crownH;
      } else if (kind === 'beanie') {
        // C1-smooth knit dome without any hard radial kink or step tear at cuff top
        domeH = Math.pow(Math.sin(v * Math.PI * 0.5), 0.86) * crownH;
        const lowerSnug = 1.0 - 0.05 * smoothstep(0.0, 0.34, v);
        const upperDome = v <= 0.30 ? 1.0 : Math.pow(Math.cos(((v - 0.30) / 0.70) * Math.PI * 0.5), 0.76);
        radialScaleX = v === 1 ? 0 : lowerSnug * upperDome;
        radialScaleZ = radialScaleX;
      } else if (kind === 'headscarf') {
        radialScaleX = v === 1 ? 0 : (0.97 * (v < 0.4 ? 1.0 - v * 0.08 : Math.cos(((v - 0.4) / 0.6) * Math.PI * 0.5)));
        radialScaleZ = radialScaleX;
      }

      // Smooth rounded knit cuff swell (C1 continuous, zero hard step crease at v=0.28)
      const cuffThick = isBeanieCuffed ? Math.sin(clamp(v / 0.34, 0, 1) * Math.PI) * 0.0045 : 0;
      const rx = v === 1 ? 0 : (rxBase + cuffThick) * radialScaleX;
      const rz = v === 1 ? 0 : (rzBase + cuffThick) * radialScaleZ;

      for (let j = 0; j <= nxCrown; j++) {
        const theta = -Math.PI + (j / nxCrown) * 2 * Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        // C-infinity smooth rim contour hugging lower occiput & front brow cleanly
        const frontW = Math.max(0, cosT);
        const backW = Math.max(0, -cosT);
        const yTilt = kind === 'baseball_cap'
          ? (-0.002 * cosT - 0.008 * cosT * cosT - 0.003 * Math.max(0, -cosT)) * (1 - v)
          : kind === 'beanie'
            ? (isKippah ? -0.006 * cosT * (1 - v) : (0.002 * frontW - 0.022 * Math.pow(backW, 1.3)) * (1 - v))
            : (kind === 'headscarf' && cosT < 0 ? cosT * 0.032 * (1 - v) : -0.012 * cosT * (1 - v));
        // Pinched longitudinal crease in fedora / cowboy crowns
        let creaseDip = 0;
        if ((kind === 'fedora' || kind === 'cowboy') && v > 0.74) {
          const ridgeDip = Math.exp(-Math.pow(sinT / 0.35, 2));
          creaseDip = -0.016 * ridgeDip * smoothstep(0.74, 0.96, v);
        }
        // Gentle strap hug around lower rim (`v < 0.18`) + subtle front brow corner clearance
        const bandTuck = kind === 'baseball_cap'
          ? 1 - 0.015 * (1 - smoothstep(0.0, 0.18, v)) * (0.40 + 0.60 * Math.max(0, -cosT))
          : 1.0;
        const browCornerClear = ((kind === 'baseball_cap' || kind === 'beanie') && cosT > 0.15)
          ? 0.0032 * smoothstep(0.15, 0.85, cosT) * (1 - smoothstep(0.0, 0.35, v))
          : 0;
        const x = (rx + browCornerClear) * bandTuck * sinT;
        const z = cz + (rz + browCornerClear) * bandTuck * cosT;
        const y = yBaseStart + domeH + yTilt + creaseDip;
        verts.push(x, y, z);
        deformWeights.push(0.0);
        const backMask = (kind === 'baseball_cap' || kind === 'beanie') ? (1 - smoothstep(-0.55, -0.08, cosT)) : 0;
        const vFrontCap = clamp(vCapSeam + v * (0.90 - vCapSeam), 0.04, 0.94);
        let vTex;
        let uTex;
        if (atlasMeta) {
          const baseVRel = (kind === 'fedora' || kind === 'cowboy')
            ? clamp(0.28 + v * 0.64, 0.06, 0.94)
            : (kind === 'baseball_cap'
              ? clamp(vCapSeam + v * (0.90 - vCapSeam), 0.10, 0.92)
              : clamp(0.12 + v * 0.80, 0.06, 0.94));
          vTex = mapAtlasCrownV(baseVRel, v);
          uTex = mapAtlasU(theta);
        } else if (kind === 'baseball_cap') {
          vTex = vFrontCap * (1 - backMask) + clamp(0.84 + v * 0.08, 0.84, 0.92) * backMask;
          const apexSpread = 0.36 * (1 - 0.78 * backMask) * (1 - 0.70 * smoothstep(0.72, 1.0, v));
          uTex = clamp(0.5 + apexSpread * sinT, 0.04, 0.96);
        } else if (kind === 'beanie') {
          // Sample strictly inside contiguous crown rows [vCrownLower..vCrownUpper] and clamp per-row so
          // Peruvian earflap braids / pom-pom neck gaps never appear on the beanie crown.
          const hasExteriorFeature = maskInfo.hasTopKnob || maskInfo.hasSplitBraids;
          const vCrownUpper = hasExteriorFeature
            ? Math.max(vBeanieLo + 0.22, vBeanieHi - 0.02)
            : Math.min(0.76, vBeanieLo + 0.80 * beanieCrownSpan);
          const vCrownLower = clamp(vBeanieLo + 0.03 * beanieCrownSpan, 0.05, vCrownUpper - 0.14);
          const vFrontBeanie = clamp(vCrownLower + v * (vCrownUpper - vCrownLower), vCrownLower, vCrownUpper);
          const vBackStart = Math.max(vCrownLower + (vCrownUpper - vCrownLower) * 0.42, vCrownUpper - 0.34);
          const vBackBeanie = clamp(vBackStart + v * (vCrownUpper - vBackStart), vBackStart, vCrownUpper);
          vTex = vFrontBeanie * (1 - backMask) + vBackBeanie * backMask;
          const beanieSpread = uBeanieHalf * (1 - 0.72 * backMask) * (1 - smoothstep(0.45, 1.0, v));
          uTex = clampUVToOpaqueRow(clamp(uBeanieC + beanieSpread * sinT, uBeanieMin, uBeanieMax), vTex, 0.03);
        } else {
          vTex = (kind === 'fedora' || kind === 'cowboy')
            ? clamp(0.28 + v * 0.64, 0.04, 0.96)
            : clamp(0.10 + v * 0.84, 0.04, 0.96);
          uTex = clamp(0.5 + 0.40 * sinT, 0.04, 0.96);
        }
        uvs.push(uTex, vTex);
      }
    }

    for (let i = 0; i < nyCrown; i++) {
      for (let j = 0; j < nxCrown; j++) {
        const a = i * (nxCrown + 1) + j;
        const b = a + 1;
        const c = a + (nxCrown + 1);
        const d = c + 1;
        const thetaMid = -Math.PI + ((j + 0.5) / nxCrown) * 2 * Math.PI;
        if (kind === 'baseball_cap' || kind === 'beanie' || Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
        else backIndices.push(a, c, b, b, c, d);
      }
    }

    // 1b. Optional 3D Fluffy Pom-Pom & Hanging Peruvian Earflap Braids for Beanies
    if (kind === 'beanie' && !isKippah) {
      const hasPomTerm = /pom[\s-]?pom|pompom|bobble|פונפון|ポンポン|방울/i.test(fullText);
      if ((hasPomTerm || maskInfo.hasTopKnob) && !hasHoodOn) {
        const nyP = 8;
        const nxP = 14;
        const rPom = 0.025;
        const pomYCenter = yBaseStart + crownH + 0.014;
        const pomZCenter = cz;
        const vPom = maskInfo.hasTopKnob
          ? clamp(vBeanieHi + 0.06, 0.80, 0.94)
          : clamp(vBeanieHi - 0.08, 0.65, 0.85);
        const [uPomMin, uPomMax] = sampleOpaqueUSpan(shellMask, vPom, 'full');
        const uPomC = (uPomMin + uPomMax) * 0.5;
        const uPomHalf = Math.min(0.10, Math.max(0.02, (uPomMax - uPomMin) * 0.35));
        const pomStart = verts.length / 3;
        for (let i = 0; i <= nyP; i++) {
          const phi = -Math.PI * 0.5 + (i / nyP) * Math.PI;
          const cosPhi = Math.cos(phi);
          const sinPhi = Math.sin(phi);
          for (let j = 0; j <= nxP; j++) {
            const th = -Math.PI + (j / nxP) * 2 * Math.PI;
            const tuft = 1 + 0.08 * Math.sin(3 * phi) * Math.cos(5 * th);
            const r = rPom * tuft;
            const x = r * cosPhi * Math.sin(th);
            const y = pomYCenter + r * sinPhi;
            const z = pomZCenter + r * cosPhi * Math.cos(th);
            verts.push(x, y, z);
            deformWeights.push(0.0);
            const uP = clamp(uPomC + uPomHalf * Math.sin(th) * cosPhi, 0.04, 0.96);
            const vP = clamp(vPom + 0.03 * sinPhi, 0.04, 0.96);
            uvs.push(uP, vP);
          }
        }
        for (let i = 0; i < nyP; i++) {
          for (let j = 0; j < nxP; j++) {
            const a = pomStart + i * (nxP + 1) + j;
            const b = a + 1;
            const c = a + (nxP + 1);
            const d = c + 1;
            frontIndices.push(a, c, b, b, c, d);
          }
        }
      }

      if (maskInfo.hasSplitBraids) {
        const nyBr = 12;
        const nxBr = 10;
        const braidDrop = 0.145;
        const addHangingBraid = (side) => {
          const startIdx = verts.length / 3;
          const reg = side < 0 ? 'left_leg' : 'right_leg';
          const vBraidTop = clamp(vBeanieLo - 0.02, 0.14, 0.72);
          for (let i = 0; i <= nyBr; i++) {
            const vb = i / nyBr; // 0 = top seamlessly tucked at beanie rim, 1 = bottom tassel tip
            const y = yBaseStart + 0.004 - vb * braidDrop;
            // Flare gently past avatar ears (|x| <= 0.0873 at y=1.66) then taper down to a compact braided cord
            const earFlare = Math.sin(clamp(vb / 0.35, 0, 1) * Math.PI * 0.5) * (1 - smoothstep(0.28, 0.72, vb));
            const cxSide = side * (rxBase * 0.97 + 0.015 * earFlare - 0.006 * smoothstep(0.45, 1.0, vb));
            const czSide = cz - 0.012 - 0.006 * vb;
            const tUpper = vb / 0.25;
            const tLower = (vb - 0.25) / 0.75;
            const cordRx = vb < 0.25 ? (0.010 - 0.0015 * tUpper) : (0.0085 - 0.0040 * tLower);
            const cordRz = vb < 0.25 ? (0.024 - 0.010 * tUpper) : (0.014 - 0.0085 * tLower);
            const vSample = clamp(vBraidTop + (0.06 - vBraidTop) * vb, 0.05, 0.85);
            const [uS0, uS1] = sampleOpaqueUSpan(shellMask, vSample, reg);
            const uSC = (uS0 + uS1) * 0.5;
            const uSH = Math.max(0.015, (uS1 - uS0) * 0.35);
            for (let j = 0; j <= nxBr; j++) {
              const th = -Math.PI + (j / nxBr) * 2 * Math.PI;
              const twist = 1 + 0.09 * Math.sin(vb * Math.PI * 10 + th * 2);
              const x = cxSide + cordRx * twist * Math.sin(th);
              const z = czSide + cordRz * twist * Math.cos(th);
              verts.push(x, y, z);
              deformWeights.push(0.0);
              uvs.push(clamp(uSC + uSH * Math.sin(th), 0.03, 0.97), vSample);
            }
          }
          for (let i = 0; i < nyBr; i++) {
            for (let j = 0; j < nxBr; j++) {
              const a = startIdx + i * (nxBr + 1) + j;
              const b = a + 1;
              const c = a + (nxBr + 1);
              const d = c + 1;
              frontIndices.push(a, c, b, b, c, d);
            }
          }
        };
        addHangingBraid(-1);
        addHangingBraid(1);
      }
    }

    // 2. Volumetric Seamless Front Visor (`baseball_cap`)
    //    Tucks 4mm inside crown sweatband so zero seam pinholes appear, wraps closed top+edge+underside
    //    thickness (~2.8mm), and fades smoothly to 0 extension & 0 drop at both temples (no side steps).
    if (kind === 'baseball_cap') {
      const innerBandStart = verts.length / 3;
      const nxBand = nxCrown;
      for (let r = 0; r <= 1; r++) {
        const scaleR = r === 0 ? 1.0 : 0.935;
        const lipLift = r === 0 ? 0.0 : 0.0055;
        for (let j = 0; j <= nxBand; j++) {
          const theta = -Math.PI + (j / nxBand) * 2 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const yRimTilt = -0.002 * cosT - 0.008 * cosT * cosT - 0.003 * Math.max(0, -cosT);
          const rimTuck = 1 - 0.015 * (0.40 + 0.60 * Math.max(0, -cosT));
          const rimBrowClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) : 0;
          verts.push((rxBase + rimBrowClear) * scaleR * rimTuck * sinT, yBaseStart + yRimTilt + lipLift, cz + (rzBase + rimBrowClear) * scaleR * rimTuck * cosT);
          deformWeights.push(0.0);
          uvs.push(clamp(0.5 + 0.12 * sinT, 0.35, 0.65), 0.86);
        }
      }
      for (let j = 0; j < nxBand; j++) {
        const a = innerBandStart + j;
        const b = a + 1;
        const c = a + (nxBand + 1);
        const d = c + 1;
        frontIndices.push(a, b, c, b, d, c);
      }

      const visorStartIdx = verts.length / 3;
      const nxV = 28;
      const visorLen = isMale ? 0.066 : 0.062;
      const thetaMax = 0.34 * Math.PI;
      // Profile stations around visor thickness loop: [radialFrac, surfaceSide (+1 top, 0 tip, -1 bot), vUv]
      const visorStations = [
        [-0.08,  1.0, 0.02], // tucked cleanly inside lower crown wall
        [ 0.00,  0.4, 0.05], // overlaps slightly under outer crown rim (zero pinhole gap)
        [ 0.35,  1.0, 0.34],
        [ 0.72,  1.0, 0.68],
        [ 0.97,  0.75, 0.93],
        [ 1.00,  0.00, 0.98],
        [ 0.97, -0.75, 0.93],
        [ 0.65, -1.0, 0.62],
        [ 0.25, -1.0, 0.26],
        [ 0.00, -1.0, 0.05],
        [-0.08, -1.0, 0.02],
      ];
      for (let i = 0; i < visorStations.length; i++) {
        const [radFrac, sideY, vUv] = visorStations[i];
        const vExt = Math.max(0, radFrac);
        const tuckScale = radFrac < 0 ? (1 + radFrac * 0.72) : 1.0;
        for (let j = 0; j <= nxV; j++) {
          const u = j / nxV;
          const theta = -thetaMax + u * (2 * thetaMax);
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          const edgeFade = Math.sin(u * Math.PI); // strictly 0 at both temple corners
          const yRoot = yBrim - 0.002 * cosT - 0.008 * cosT * cosT;
          const rootTuck = 1 - 0.015 * 0.40;
          const rootBrowClear = cosT > 0.15 ? 0.0032 * smoothstep(0.15, 0.85, cosT) : 0;
          const extendR = vExt * visorLen * Math.pow(edgeFade, 1.25);
          const archDrop = vExt * edgeFade * (0.011 + 0.004 * (1 - edgeFade));
          const halfThick = 0.0014 * edgeFade * (1 - 0.20 * vExt);
          const tuckLift = radFrac < 0 ? 0.0042 * edgeFade : (radFrac === 0 && sideY > 0 ? 0.0012 * edgeFade : 0);
          const x = ((rxBase + rootBrowClear) * rootTuck * tuckScale + extendR * 0.09) * sinT;
          const z = cz + ((rzBase + rootBrowClear) * rootTuck * tuckScale + extendR) * cosT;
          const y = yRoot - archDrop + sideY * halfThick + tuckLift;
          verts.push(x, y, z);
          deformWeights.push(0.0);
          uvs.push(
            atlasMeta ? mapAtlasU(theta) : clamp(0.24 + u * 0.52, 0.04, 0.96),
            atlasMeta ? mapAtlasPanV(clamp((vCapSeam - 0.02) * (1 - vUv * 0.84), 0.04, 0.96)) : clamp((vCapSeam - 0.02) * (1 - vUv * 0.84), 0.04, 0.96)
          );
        }
      }
      const nSt = visorStations.length;
      for (let i = 0; i < nSt - 1; i++) {
        for (let j = 0; j < nxV; j++) {
          const a = visorStartIdx + i * (nxV + 1) + j;
          const b = a + 1;
          const c = a + (nxV + 1);
          const d = c + 1;
          frontIndices.push(a, c, b, b, c, d);
        }
      }
    }

    // 3. Dedicated Women's Hat Geometries (sun_hat, cloche, pillbox, fascinator, boater, visor, bucket)
    if (kind === 'sun_hat' || kind === 'boater' || kind === 'cloche' || kind === 'bucket' || kind === 'pillbox' || kind === 'fascinator' || kind === 'visor') {
      if (kind === 'visor') {
        // Open-top crownless sun visor: brow headband (top hair 100% visible) + curved front bill
        verts.length = 0; uvs.length = 0; deformWeights.length = 0; frontIndices.length = 0; backIndices.length = 0;
        const bandH = 0.032;
        const nxB = 32;
        const bandStart = verts.length / 3;
        for (let i = 0; i <= 1; i++) {
          const y = yBrim + (i === 0 ? -0.004 : bandH);
          for (let j = 0; j <= nxB; j++) {
            const theta = -Math.PI + (j / nxB) * 2 * Math.PI;
            verts.push(rxBase * 0.99 * Math.sin(theta), y, cz + rzBase * 0.99 * Math.cos(theta));
            deformWeights.push(0.0);
            uvs.push(j / nxB, 0.25 + i * 0.40);
          }
        }
        for (let j = 0; j < nxB; j++) {
          const a = bandStart + j, b = a + 1, c = a + nxB + 1, d = c + 1;
          if (Math.cos(-Math.PI + ((j + 0.5) / nxB) * 2 * Math.PI) >= 0) frontIndices.push(a, c, b, b, c, d);
          else backIndices.push(a, c, b, b, c, d);
        }
        // Wide curved forward sun visor bill
        const vStart = verts.length / 3;
        const nxV = 24;
        const nyV = 5;
        const thMax = 0.42 * Math.PI;
        const billLen = isMale ? 0.088 : 0.094;
        for (let i = 0; i <= nyV; i++) {
          const v = i / nyV;
          for (let j = 0; j <= nxV; j++) {
            const u = j / nxV;
            const th = -thMax + u * 2 * thMax;
            const fade = Math.pow(Math.sin(u * Math.PI), 0.75);
            const ext = v * billLen * fade;
            verts.push((rxBase + ext * 0.35) * Math.sin(th), yBrim - 0.002 - ext * 0.24, cz + (rzBase + ext) * Math.cos(th));
            deformWeights.push(0.0);
            uvs.push(clamp(0.18 + u * 0.64, 0.04, 0.96), clamp(0.10 + v * 0.65, 0.04, 0.96));
          }
        }
        for (let i = 0; i < nyV; i++) {
          for (let j = 0; j < nxV; j++) {
            const a = vStart + i * (nxV + 1) + j, b = a + 1, c = a + nxV + 1, d = c + 1;
            frontIndices.push(a, c, b, b, c, d);
          }
        }
      } else if (kind === 'fascinator') {
        // Petite sculpted disc perched asymmetrically on upper-right crown + arched ribbon/feather loops
        verts.length = 0; uvs.length = 0; deformWeights.length = 0; frontIndices.length = 0; backIndices.length = 0;
        const fx = 0.052;
        const fy = yBrim + 0.072;
        const fz = cz + 0.014;
        const discR = 0.068;
        const nr = 5, nt = 24;
        const discStart = verts.length / 3;
        const tilt = 0.48; // ~28 deg toward right temple
        const cosTilt = Math.cos(tilt), sinTilt = Math.sin(tilt);
        for (let i = 0; i <= nr; i++) {
          const r = (i / nr) * discR;
          for (let j = 0; j <= nt; j++) {
            const th = (j / nt) * Math.PI * 2;
            const lx = r * Math.cos(th) * 1.15;
            const ly = (i === 0 ? 0.010 : 0.010 * (1 - i / nr));
            const lz = r * Math.sin(th) * 0.85;
            verts.push(fx + lx * cosTilt - ly * sinTilt, fy + lx * sinTilt + ly * cosTilt, fz + lz);
            deformWeights.push(0.0);
            uvs.push(clamp(0.5 + 0.42 * Math.cos(th) * (i / nr), 0.04, 0.96), clamp(0.5 + 0.42 * Math.sin(th) * (i / nr), 0.04, 0.96));
          }
        }
        for (let i = 0; i < nr; i++) {
          for (let j = 0; j < nt; j++) {
            const a = discStart + i * (nt + 1) + j, b = a + 1, c = a + nt + 1, d = c + 1;
            frontIndices.push(a, c, b, b, c, d);
          }
        }
        // Two sculpted couture ribbon/feather loops arching upward from disc center
        for (const loopSign of [-1, 1]) {
          const lStart = verts.length / 3;
          const nS = 10;
          for (let i = 0; i <= nS; i++) {
            const t = i / nS;
            const ang = t * Math.PI;
            const px = fx + loopSign * Math.sin(ang) * 0.036 + (t - 0.5) * 0.018;
            const py = fy + 0.012 + Math.sin(ang) * 0.056;
            const pz = fz + Math.cos(ang) * 0.022 * loopSign;
            const w = 0.009 * Math.sin(ang) + 0.003;
            verts.push(px - w, py, pz); uvs.push(0.35, t); deformWeights.push(0.0);
            verts.push(px + w, py, pz); uvs.push(0.65, t); deformWeights.push(0.0);
          }
          for (let i = 0; i < nS; i++) {
            const a = lStart + i * 2, b = a + 1, c = a + 2, d = a + 3;
            frontIndices.push(a, c, b, b, c, d);
          }
        }
      } else if (kind === 'pillbox') {
        // Brimless crisp flat-topped cylindrical pillbox hat perched lightly on crown
        verts.length = 0; uvs.length = 0; deformWeights.length = 0; frontIndices.length = 0; backIndices.length = 0;
        const pH = 0.068;
        const pRx = rxBase * 0.88;
        const pRz = rzBase * 0.82;
        const pY0 = yBrim + 0.032;
        const nxP = 32;
        const sideStart = verts.length / 3;
        for (let i = 0; i <= 4; i++) {
          const v = i / 4;
          const taper = 1.0 - 0.04 * v;
          for (let j = 0; j <= nxP; j++) {
            const th = -Math.PI + (j / nxP) * 2 * Math.PI;
            verts.push(pRx * taper * Math.sin(th), pY0 + v * pH - 0.012 * Math.cos(th), cz - 0.012 + pRz * taper * Math.cos(th));
            deformWeights.push(0.0);
            uvs.push(clamp(0.5 + 0.42 * Math.sin(th), 0.04, 0.96), clamp(0.18 + v * 0.56, 0.04, 0.96));
          }
        }
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < nxP; j++) {
            const a = sideStart + i * (nxP + 1) + j, b = a + 1, c = a + nxP + 1, d = c + 1;
            if (Math.cos(-Math.PI + ((j + 0.5) / nxP) * 2 * Math.PI) >= 0) frontIndices.push(a, c, b, b, c, d);
            else backIndices.push(a, c, b, b, c, d);
          }
        }
        // Flat top cap disc
        const capCenter = verts.length / 3;
        verts.push(0, pY0 + pH, cz - 0.012);
        deformWeights.push(0.0);
        uvs.push(0.5, 0.86);
        const topRowStart = sideStart + 4 * (nxP + 1);
        for (let j = 0; j < nxP; j++) {
          frontIndices.push(capCenter, topRowStart + j + 1, topRowStart + j);
        }
      } else {
        // Brimmed women's hats: sun_hat (wide floppy wavy brim), boater (flat rigid brim),
        // cloche (deep downward bell brim), bucket (medium downward brim)
        const brimStartIdx = verts.length / 3;
        const nyB = 6;
        const nxB = 36;
        const brimRxExtra =
          kind === 'sun_hat' ? rxBase * 1.32 :
          kind === 'boater' ? rxBase * 0.72 :
          kind === 'bucket' ? rxBase * 0.46 :
          rxBase * 0.24; // cloche
        const brimRzExtra =
          kind === 'sun_hat' ? rzBase * 1.15 :
          kind === 'boater' ? rzBase * 0.68 :
          kind === 'bucket' ? rzBase * 0.44 :
          rzBase * 0.24;
        for (let i = 0; i <= nyB; i++) {
          const v = i / nyB;
          for (let j = 0; j <= nxB; j++) {
            const theta = -Math.PI + (j / nxB) * 2 * Math.PI;
            const sinT = Math.sin(theta);
            const cosT = Math.cos(theta);
            // Under a raised hood, fold brims flush along the sides/rear while keeping a modest front peak inside the face aperture
            const effBrimRx = hasHoodOn
              ? Math.min(brimRxExtra, 0.022) * smoothstep(0.55, 0.90, cosT)
              : brimRxExtra;
            const effBrimRz = hasHoodOn
              ? Math.min(brimRzExtra, 0.022) * smoothstep(0.55, 0.90, cosT)
              : brimRzExtra;
            const curRx = rxBase + v * effBrimRx;
            const curRz = rzBase + v * effBrimRz;
            let brimSlope = 0;
            if (hasHoodOn) {
              brimSlope = -v * 0.012 * Math.max(0, cosT);
            } else if (kind === 'sun_hat') {
              brimSlope = -0.018 * v * v + 0.014 * v * Math.sin(theta * 5);
            } else if (kind === 'cloche') {
              brimSlope = -0.032 * v - 0.008 * cosT * v;
            } else if (kind === 'bucket') {
              brimSlope = -0.026 * v;
            } else {
              // boater: crisp completely flat rigid horizontal brim
              brimSlope = 0;
            }
            const yTilt = kind === 'boater' ? 0 : (kind === 'cloche' ? -0.018 * cosT - 0.014 : -0.010 * cosT);
            verts.push(curRx * sinT, yBrim + yTilt + brimSlope, cz + curRz * cosT);
            deformWeights.push(0.0);
            uvs.push(clamp(0.5 + 0.44 * sinT, 0.04, 0.96), clamp(0.28 - v * 0.22, 0.04, 0.96));
          }
        }
        for (let i = 0; i < nyB; i++) {
          for (let j = 0; j < nxB; j++) {
            const a = brimStartIdx + i * (nxB + 1) + j, b = a + 1, c = a + nxB + 1, d = c + 1;
            const thetaMid = -Math.PI + ((j + 0.5) / nxB) * 2 * Math.PI;
            if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
            else backIndices.push(a, c, b, b, c, d);
          }
        }
      }
    }

    // 3b. 360-Degree Brim (`fedora`, `cowboy`)
    if (kind === 'fedora' || kind === 'cowboy') {
      const brimStartIdx = verts.length / 3;
      const nyB = 5;
      const nxB = 28;
      const brimW = (kind === 'cowboy' ? 0.084 : (isSunHat ? 0.110 : (isBucket ? 0.056 : 0.064))) * brimRadiusScale;
      for (let i = 0; i <= nyB; i++) {
        const v = i / nyB; // 0 = crown seam, 1 = outer brim rim
        for (let j = 0; j <= nxB; j++) {
          const theta = -Math.PI + (j / nxB) * 2 * Math.PI;
          const sinT = Math.sin(theta);
          const cosT = Math.cos(theta);
          // Under a raised hood, side/rear brims fold flush with the crown while keeping a modest front peak inside the face aperture
          const effBrimW = hasHoodOn
            ? Math.min(brimW, 0.022) * smoothstep(0.55, 0.90, cosT)
            : brimW;
          const curRx = rxBase + v * effBrimW;
          const curRz = rzBase + v * effBrimW * 0.95;
          let brimSlope = -0.008 * v;
          if (hasHoodOn) {
            brimSlope = -v * 0.012 * Math.max(0, cosT);
          } else if (kind === 'cowboy') {
            // Cowboy sides roll upward while front/back snap slightly down
            brimSlope = v * (0.026 * Math.pow(Math.abs(sinT), 1.5) - 0.010 * cosT);
          } else if (isBucket || isSunHat) {
            brimSlope = -v * (isBucket ? 0.030 : 0.018);
          } else {
            brimSlope = -v * (0.012 * cosT - 0.006 * (cosT < 0 ? -cosT : 0));
          }
          const yTilt = -0.012 * cosT;
          verts.push(curRx * sinT, yBrim + yTilt + brimSlope, cz + curRz * cosT);
          deformWeights.push(0.0);
          uvs.push(
            atlasMeta ? mapAtlasU(theta) : clamp(0.5 + 0.44 * sinT, 0.04, 0.96),
            atlasMeta ? mapAtlasPanV(clamp(0.28 - v * 0.22, 0.04, 0.96)) : clamp(0.28 - v * 0.22, 0.04, 0.96)
          );
        }
      }
      for (let i = 0; i < nyB; i++) {
        for (let j = 0; j < nxB; j++) {
          const a = brimStartIdx + i * (nxB + 1) + j;
          const b = a + 1;
          const c = a + (nxB + 1);
          const d = c + 1;
          const thetaMid = -Math.PI + ((j + 0.5) / nxB) * 2 * Math.PI;
          if (Math.cos(thetaMid) >= 0) frontIndices.push(a, c, b, b, c, d);
          else backIndices.push(a, c, b, b, c, d);
        }
      }
    }
  }

  if (hasHoodOn) {
    clampHeadwearVerticesToRaisedHood(verts, { isMale, kind });
  }

  const allIndices = [...frontIndices, ...backIndices];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(allIndices), 1));
  geo.clearGroups();
  geo.addGroup(0, frontIndices.length, 0);
  geo.addGroup(frontIndices.length, backIndices.length, 1);
  geo.computeVertexNormals();
  if (hijabBackPoleRange && geo.attributes.normal) {
    const nAttr = geo.attributes.normal;
    for (let idx = hijabBackPoleRange[0]; idx <= hijabBackPoleRange[1]; idx++) {
      nAttr.setXYZ(idx, 0, 0, -1);
    }
    nAttr.needsUpdate = true;
  }
  if (hijabWeldPairs && geo.attributes.normal) {
    const nAttr = geo.attributes.normal;
    for (let k = 0; k < hijabWeldPairs.length; k++) {
      const [ia, ib] = hijabWeldPairs[k];
      const nxW = nAttr.getX(ia) + nAttr.getX(ib);
      const nyW = nAttr.getY(ia) + nAttr.getY(ib);
      const nzW = nAttr.getZ(ia) + nAttr.getZ(ib);
      const len = Math.hypot(nxW, nyW, nzW) || 1;
      nAttr.setXYZ(ia, nxW / len, nyW / len, nzW / len);
      nAttr.setXYZ(ib, nxW / len, nyW / len, nzW / len);
    }
    nAttr.needsUpdate = true;
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    ...(geo.userData || {}),
    hatKind: kind,
    yBrim,
    yTop: geo.boundingBox?.max?.y || yBrim + 0.1,
    crownHeightScale: Number(crownHeightScale.toFixed(3)),
    brimRadiusScale: Number(brimRadiusScale.toFixed(3)),
    ...(hijabHemVertStart != null ? { hijabHemVertStart } : {}),
  };
  return geo;
}
