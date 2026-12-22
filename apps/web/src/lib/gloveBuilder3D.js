import * as THREE from 'three';
import { GLOVE_ROLE_REGEX, isGloveText } from './garmentClassifier';
export { GLOVE_ROLE_REGEX, isGloveText };

const MITTEN_STYLE_REGEX =
  /(?:(?:^|[^\p{L}\p{N}])(?:mittens?|mitts?|moufles?|manoplas?|fausthandschuhe?|manopole|варежк[иа]?|рукавиц[ыа]?|מיטנס|אגרוף)(?=$|[^\p{L}\p{N}])|连指手套|ミトン|벙어리장갑|मिटन्स)/iu;

const FINGERLESS_STYLE_REGEX =
  /(?:(?:^|[^\p{L}\p{N}])(?:fingerless|half[\s-]*finger|open[\s-]*finger|mitaines?|fingerlose|senza\s*dita|без\s*пальцев|cycling\s*gloves?|driving\s*gloves?|gym\s*gloves?|lifting\s*gloves?|ללא\s*אצבעות|בלי\s*אצבעות|חצי\s*אצבע|بدون\s*أصابع)(?=$|[^\p{L}\p{N}])|露指|半指|指なし|반장갑)/iu;

const OPERA_STYLE_REGEX =
  /(?:(?:^|[^\p{L}\p{N}])(?:opera|elbow[\s-]*length|evening\s*gloves?|long\s*gloves?|guantes?\s*largos?|gants?\s*longs?|operahandschuhe|lange\s*handschuhe|длинные\s*перчатки|ארוכות|כפפות\s*ערב|מרפק)(?=$|[^\p{L}\p{N}])|长手套|ロンググローブ|롱\s*글러브)/iu;

const KNIT_SPORT_REGEX =
  /(?:(?:^|[^\p{L}\p{N}])(?:knit|knitted|wool|ribbed|fleece|cashmere|sport|thermal|winter|ski|running|סרוג|צמר|ספורט|תרמי|חורף|מחמם|трикотаж|шерст|спорт|вяза|محبوك|صوف|رياض)(?=$|[^\p{L}\p{N}])|针织|毛线|运动|ニット|スポーツ|니트|스포츠)/iu;

const LEATHER_REGEX =
  /(?:(?:^|[^\p{L}\p{N}])(?:leather|suede|faux[\s-]*leather|nappa|lambskin|pelle|cuir|leder|cuero|couro|leer|עור|זמש|кожа|замш|جلد)(?=$|[^\p{L}\p{N}])|皮革|真皮|レザー|가죽)/iu;

const SATIN_REGEX =
  /(?:(?:^|[^\p{L}\p{N}])(?:satin|silk|lace|velvet|mesh|tulle|sheer|סאטן|משי|תחרה|קטיפה|טול|атлас|шелк|кружев|бархат|حرير|ساتان|دانتيل)(?=$|[^\p{L}\p{N}])|丝绸|缎|サテン|レース|새틴|레이스)/iu;

/**
 * Resolves anatomical and material properties for a glove/mitten garment.
 */
export function resolveGloveSpec(garment = null, layout = null) {
  const parts = [
    garment?.role,
    garment?.category,
    garment?.sub_category,
    garment?.subcategory,
    garment?.item_type,
    garment?.name,
    garment?.title,
    garment?.caption,
    garment?.material,
    Array.isArray(garment?.tags) ? garment.tags.join(' ') : '',
  ];
  const text = parts.filter(Boolean).join(' ');

  let style = 'regular';
  if (MITTEN_STYLE_REGEX.test(text)) {
    style = 'mittens';
  } else if (FINGERLESS_STYLE_REGEX.test(text)) {
    style = 'fingerless';
  } else if (OPERA_STYLE_REGEX.test(text)) {
    style = 'opera';
  }

  let materialType = 'knit';
  if (LEATHER_REGEX.test(text)) {
    materialType = 'leather';
  } else if (SATIN_REGEX.test(text)) {
    materialType = 'satin';
  } else if (KNIT_SPORT_REGEX.test(text) || style === 'mittens') {
    materialType = 'knit';
  }

  const hasRibbedCuff =
    style !== 'opera' && (materialType === 'knit' || KNIT_SPORT_REGEX.test(text));

  let cuffLengthM = 0.062;
  if (style === 'opera') {
    cuffLengthM = 0.20;
  } else if (materialType === 'leather' && !KNIT_SPORT_REGEX.test(text)) {
    cuffLengthM = 0.045;
  } else if (hasRibbedCuff) {
    cuffLengthM = 0.068;
  }

  const measuredBoxAspect =
    layout?.leftHandBox?.boxAspect ??
    layout?.rightHandBox?.boxAspect ??
    layout?.boxAspect ??
    null;
  if (Number.isFinite(measuredBoxAspect) && measuredBoxAspect > 0) {
    const scaledCuff = Math.max(0.035, Math.min(0.24, 0.035 + (measuredBoxAspect - 1.85) * 0.068));
    cuffLengthM = style === 'opera' ? Math.max(0.18, scaledCuff) : scaledCuff;
  }

  return {
    style,
    materialType,
    hasRibbedCuff,
    cuffLengthM,
    text,
  };
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function rgbToHex(r, g, b) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Extracts pair vs single bounding boxes, cuff/palm/finger vertical zones, thumb side,
 * and verified opaque foreground column anchors from a cutout glove photo RGBA buffer.
 */
export function extractGlovePhotoLayout(rgbaData, w, h) {
  const fallbackBox = {
    uMin: 0.10,
    uMax: 0.90,
    vTip: 0.05,
    vKnuckle: 0.36,
    vWrist: 0.72,
    vCuffTop: 0.95,
    thumbSide: 'left',
    thumbVisible: true,
    fingerSpans: [
      [0.71, 0.85],
      [0.54, 0.68],
      [0.37, 0.51],
      [0.20, 0.34],
      [0.12, 0.24],
    ],
    fingerUs: [0.78, 0.61, 0.44, 0.27, 0.18],
    palmSafeU: [0.26, 0.74],
  };
  const fallbackRightBox = {
    ...fallbackBox,
    thumbSide: 'right',
    fingerSpans: [
      [0.14, 0.28],
      [0.30, 0.44],
      [0.45, 0.59],
      [0.60, 0.74],
      [0.76, 0.88],
    ],
    fingerUs: [0.21, 0.37, 0.52, 0.67, 0.82],
  };
  const fallback = {
    isPair: false,
    leftBox: fallbackBox,
    rightBox: fallbackRightBox,
    leftHandBox: fallbackBox,
    rightHandBox: fallbackRightBox,
    thumbArrangement: 'lateral',
    thumbVisible: true,
    dominantHex: '#6c7278',
    cuffHex: '#5a6066',
  };
  if (!rgbaData || !w || !h) return fallback;

  const isFg = (col, row) => {
    const idx = (row * w + col) * 4;
    const a = rgbaData[idx + 3];
    if (a < 48) return false;
    const r = rgbaData[idx];
    const g = rgbaData[idx + 1];
    const b = rgbaData[idx + 2];
    if (a < 230 && r > 242 && g > 242 && b > 242) return false;
    return true;
  };

  let minRow = h, maxRow = -1, minCol = w, maxCol = -1;
  const colCounts = new Int32Array(w);
  for (let row = 0; row < h; row++) {
    for (let col = 0; col < w; col++) {
      if (isFg(col, row)) {
        if (row < minRow) minRow = row;
        if (row > maxRow) maxRow = row;
        if (col < minCol) minCol = col;
        if (col > maxCol) maxCol = col;
        colCounts[col]++;
      }
    }
  }
  if (maxRow <= minRow + 8 || maxCol <= minCol + 8) return fallback;

  // Detect side-by-side glove pair via column density valley near horizontal midpoint
  const spanW = maxCol - minCol;
  const midStart = minCol + Math.floor(spanW * 0.34);
  const midEnd = minCol + Math.ceil(spanW * 0.66);
  let valleyCol = -1;
  let valleyCount = Infinity;
  for (let c = midStart; c <= midEnd; c++) {
    if (colCounts[c] < valleyCount) {
      valleyCount = colCounts[c];
      valleyCol = c;
    }
  }
  const peakLeft = Math.max(...colCounts.slice(minCol, Math.max(minCol + 1, valleyCol)));
  const peakRight = Math.max(...colCounts.slice(Math.min(w - 1, valleyCol + 1), maxCol + 1));
  const isPair =
    valleyCol > minCol + 4 &&
    valleyCol < maxCol - 4 &&
    valleyCount <= Math.max(2, Math.min(peakLeft, peakRight) * 0.16);

  const analyzeBox = (c0, c1, r0, r1) => {
    const bw = Math.max(1, c1 - c0);
    const rowBoxes = [];
    for (let r = r0; r <= r1; r++) {
      let fc = -1, lc = -1, cnt = 0;
      const runs = [];
      let inRun = false, runStart = 0;
      for (let c = c0; c <= c1; c++) {
        const fg = isFg(c, r);
        if (fg) {
          if (fc < 0) fc = c;
          lc = c;
          cnt++;
          if (!inRun) { inRun = true; runStart = c; }
        } else if (inRun) {
          inRun = false;
          if (c - 1 - runStart >= 2) runs.push([runStart, c - 1]);
        }
      }
      if (inRun && c1 - runStart >= 2) runs.push([runStart, c1]);
      if (cnt > 0) rowBoxes.push({ r, fc, lc, cnt, runs });
    }
    if (!rowBoxes.length) {
      return fallback.leftBox;
    }

    const topR = rowBoxes[0].r;
    const botR = rowBoxes[rowBoxes.length - 1].r;
    const heightR = Math.max(8, botR - topR);

    // Find split rows where multiple finger runs emerge in lower 45% of glove
    let knuckleRow = topR + Math.round(heightR * 0.64);
    for (let i = 0; i < rowBoxes.length; i++) {
      const rb = rowBoxes[i];
      const frac = (rb.r - topR) / heightR;
      if (frac >= 0.56 && frac <= 0.80 && rb.runs.length >= 3) {
        knuckleRow = rb.r;
        break;
      }
    }

    // Measure thumb bulge drop AND lower-fingertip lateral asymmetry (handles folded/tucked thumbs)
    let leftExtentMid = 0, rightExtentMid = 0;
    let leftExtentLow = 0, rightExtentLow = 0;
    let lowLeftFg = 0, lowLeftTotal = 0;
    let lowRightFg = 0, lowRightTotal = 0;
    const centerC = (c0 + c1) * 0.5;
    const lowLeftEnd = Math.floor(c0 + bw * 0.25);
    const lowRightStart = Math.ceil(c0 + bw * 0.75);
    for (const rb of rowBoxes) {
      const frac = (rb.r - topR) / heightR;
      if (frac >= 0.48 && frac <= 0.72) {
        leftExtentMid = Math.max(leftExtentMid, centerC - rb.fc);
        rightExtentMid = Math.max(rightExtentMid, rb.lc - centerC);
      } else if (frac >= 0.82 && frac <= 0.96) {
        leftExtentLow = Math.max(leftExtentLow, centerC - rb.fc);
        rightExtentLow = Math.max(rightExtentLow, rb.lc - centerC);
      }
      if (frac >= 0.82 && frac <= 0.92) {
        for (let c = c0; c <= lowLeftEnd; c++) {
          lowLeftTotal++;
          if (isFg(c, rb.r)) lowLeftFg++;
        }
        for (let c = lowRightStart; c <= c1; c++) {
          lowRightTotal++;
          if (isFg(c, rb.r)) lowRightFg++;
        }
      }
    }
    const leftDrop = leftExtentMid - leftExtentLow;
    const rightDrop = rightExtentMid - rightExtentLow;
    const leftLowMass = lowLeftTotal > 0 ? lowLeftFg / lowLeftTotal : 0;
    const rightLowMass = lowRightTotal > 0 ? lowRightFg / lowRightTotal : 0;
    const dropGap = Math.max(3, bw * 0.05);
    const rawThumbSide = leftDrop > rightDrop + dropGap
      ? 'left'
      : rightDrop > leftDrop + dropGap
        ? 'right'
        : leftLowMass < rightLowMass
          ? 'right'
          : 'left';

    // Convert pixel row to Three.js UV V (1 = top of image, 0 = bottom of image)
    const toU = (c) => clamp01((c + 0.5) / w);
    const toV = (r) => clamp01(1 - (r + 0.5) / h);

    const vCuffTop = toV(topR + Math.max(3, Math.round(heightR * 0.035)));
    const vWrist = toV(topR + Math.round(heightR * 0.28));
    const vKnuckle = toV(knuckleRow);
    const vTip = toV(botR - Math.max(4, Math.round(heightR * 0.048)));

    // Find tight foreground span in palm/cuff band for UV mapping without side halos
    const palmRows = rowBoxes.filter((rb) => {
      const frac = (rb.r - topR) / heightR;
      return frac >= 0.25 && frac <= 0.58;
    });
    const pFc = palmRows.length ? median(palmRows.map((rb) => rb.fc)) : c0;
    const pLc = palmRows.length ? median(palmRows.map((rb) => rb.lc)) : c1;
    const padU = Math.max(3, (pLc - pFc) * 0.08);
    const uMin = toU(pFc + padU);
    const uMax = toU(pLc - padU);
    const palmSafeU = [
      uMin + (uMax - uMin) * 0.26,
      uMin + (uMax - uMin) * 0.74,
    ];

    // Record per-row inset opaque [uL, uR] bins across the upper 68% (cuff -> knuckles)
    // skipping tiny corner tips so slanted cuffs never collapse the top-row span
    const cuffRefRows = rowBoxes.filter((rb) => {
      const frac = (rb.r - topR) / heightR;
      return frac >= 0.06 && frac <= 0.24;
    });
    const minValidW = cuffRefRows.length
      ? Math.max(6, Math.round(median(cuffRefRows.map((rb) => rb.lc - rb.fc)) * 0.55))
      : Math.max(6, Math.round((pLc - pFc) * 0.50));
    const fullRowBoxes = rowBoxes.filter((rb) => rb.lc - rb.fc >= minValidW);
    const activeRows = fullRowBoxes.length ? fullRowBoxes : rowBoxes;
    const rowSpans = [];
    const nSpanBins = 16;
    for (let b = 0; b <= nSpanBins; b++) {
      const targetR = topR + Math.round((b / nSpanBins) * heightR * 0.68);
      const rb = activeRows.find((x) => x.r >= targetR) || activeRows[activeRows.length - 1];
      const inset = Math.max(4, Math.round((rb.lc - rb.fc) * 0.09));
      rowSpans.push([toU(rb.fc + inset), toU(Math.max(rb.fc + inset + 1, rb.lc - inset))]);
    }

    // Inspect finger runs around 74%..84% down from top so each digit gets an inset [uL, uR]
    // span strictly inside opaque cloth (eliminating single-column barcode striping without sampling gaps).
    const insetSpan = (runA, runB) => {
      const rw = runB - runA;
      const pad = Math.min(rw * 0.22, Math.max(2, rw * 0.14));
      return [toU(runA + pad), toU(Math.max(runA + pad + 1, runB - pad))];
    };
    let bestFingerRow = null;
    for (let frac = 0.76; frac <= 0.84; frac += 0.02) {
      const candR = Math.min(botR - 2, Math.max(knuckleRow + 2, topR + Math.round(heightR * frac)));
      const rb = rowBoxes.find((x) => x.r >= candR);
      if (rb && (!bestFingerRow || rb.runs.length > bestFingerRow.runs.length)) {
        bestFingerRow = rb;
      }
      if (bestFingerRow && bestFingerRow.runs.length >= 5) break;
    }
    if (!bestFingerRow) {
      bestFingerRow = rowBoxes[Math.floor(rowBoxes.length * 0.78)];
    }

    const midRows = rowBoxes.filter((rb) => {
      const frac = (rb.r - topR) / heightR;
      return frac >= 0.56 && frac <= 0.66;
    });
    const fingerBandRows = rowBoxes.filter((rb) => {
      const frac = (rb.r - topR) / heightR;
      return frac >= 0.74 && frac <= 0.82;
    });
    const midW = midRows.length ? median(midRows.map((rb) => rb.lc - rb.fc)) : bw;
    const fingerBandW = fingerBandRows.length ? median(fingerBandRows.map((rb) => rb.lc - rb.fc)) : bw;
    const hasFiveRuns = rowBoxes.some((rb) => {
      const frac = (rb.r - topR) / heightR;
      return frac >= 0.66 && frac <= 0.84 && rb.runs.length >= 5;
    });
    const boxThumbVisible = hasFiveRuns || (fingerBandW > 0 && midW >= fingerBandW * 1.16);

    const spanU = uMax - uMin;
    // Trim each digit span strictly inside opaque foreground pixels at mid-digit height
    // so fallback thumb/finger spans never brush against background cutout gaps.
    const clampSpanToFg = (span, rowRatio) => {
      const checkR = Math.min(botR - 2, Math.max(knuckleRow, topR + Math.round(heightR * rowRatio)));
      const cs = Math.max(c0, Math.floor(span[0] * w));
      const ce = Math.min(c1, Math.ceil(span[1] * w));
      let bestStart = -1, bestEnd = -1, curStart = -1;
      for (let c = cs; c <= ce; c++) {
        if (isFg(c, checkR)) {
          if (curStart < 0) curStart = c;
          if (c - curStart > bestEnd - bestStart) {
            bestStart = curStart;
            bestEnd = c;
          }
        } else {
          curStart = -1;
        }
      }
      if (bestEnd - bestStart >= 4) {
        return insetSpan(bestStart, bestEnd);
      }
      return palmSafeU;
    };

    const finalizeBox = (thumbSide, visibleThumb) => {
      let fingerSpans;
      if (bestFingerRow && bestFingerRow.runs.length >= 4) {
        const sorted = [...bestFingerRow.runs].sort((a, b) => a[0] - b[0]);
        let main4 = sorted.slice(0, 4);
        let thumbRun = null;
        if (visibleThumb) {
          if (sorted.length >= 5) {
            if (thumbSide === 'left') {
              thumbRun = sorted[0];
              main4 = sorted.slice(1, 5);
            } else {
              thumbRun = sorted[sorted.length - 1];
              main4 = sorted.slice(0, 4);
            }
          } else {
            for (let tf = 0.66; tf <= 0.76; tf += 0.02) {
              const tr = Math.min(botR - 2, Math.max(knuckleRow + 1, topR + Math.round(heightR * tf)));
              const trb = rowBoxes.find((x) => x.r >= tr);
              if (trb && trb.runs.length >= 5) {
                const tSorted = [...trb.runs].sort((a, b) => a[0] - b[0]);
                thumbRun = thumbSide === 'left' ? tSorted[0] : tSorted[tSorted.length - 1];
                break;
              }
            }
          }
        }
        const spans4 = main4.map(([a, b]) => insetSpan(a, b));
        const thumbSpan = !visibleThumb
          ? palmSafeU
          : thumbRun
            ? insetSpan(thumbRun[0], thumbRun[1])
            : (thumbSide === 'left'
                ? [uMin + spanU * 0.05, uMin + spanU * 0.22]
                : [uMin + spanU * 0.78, uMin + spanU * 0.95]);
        fingerSpans = thumbSide === 'left'
          ? [spans4[3], spans4[2], spans4[1], spans4[0], thumbSpan]
          : [spans4[0], spans4[1], spans4[2], spans4[3], thumbSpan];
      } else {
        const thumbFallback = !visibleThumb
          ? palmSafeU
          : (thumbSide === 'left'
              ? [uMin + spanU * 0.05, uMin + spanU * 0.22]
              : [uMin + spanU * 0.78, uMin + spanU * 0.95]);
        fingerSpans = thumbSide === 'left'
          ? [
              [uMin + spanU * 0.71, uMin + spanU * 0.89],
              [uMin + spanU * 0.49, uMin + spanU * 0.68],
              [uMin + spanU * 0.27, uMin + spanU * 0.46],
              [uMin + spanU * 0.05, uMin + spanU * 0.24],
              thumbFallback,
            ]
          : [
              [uMin + spanU * 0.05, uMin + spanU * 0.24],
              [uMin + spanU * 0.27, uMin + spanU * 0.46],
              [uMin + spanU * 0.49, uMin + spanU * 0.68],
              [uMin + spanU * 0.71, uMin + spanU * 0.89],
              thumbFallback,
            ];
      }

      fingerSpans = fingerSpans.map((sp, idx) =>
        idx === 4 && !visibleThumb ? palmSafeU : clampSpanToFg(sp, idx === 4 ? 0.72 : 0.79)
      );
      const fingerUs = fingerSpans.map(([a, b]) => (a + b) * 0.5);
      const palmW = Math.max(1, pLc - pFc);
      const boxAspect = Number((heightR / palmW).toFixed(3));

      return {
        uMin,
        uMax,
        vTip,
        vKnuckle,
        vWrist,
        vCuffTop,
        thumbSide,
        thumbVisible: visibleThumb,
        fingerSpans,
        fingerUs,
        palmSafeU,
        rowSpans,
        boxAspect,
      };
    };

    const initial = finalizeBox(rawThumbSide, boxThumbVisible);
    return {
      ...initial,
      _raw: { leftDrop, rightDrop, leftLowMass, rightLowMass, boxThumbVisible },
      finalize: finalizeBox,
    };
  };

  let leftBox, rightBox;
  if (isPair) {
    // Tighten row bounds separately for each half
    const boundsFor = (cStart, cEnd) => {
      let lr0 = h, lr1 = -1, lc0 = cEnd, lc1 = cStart;
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = cStart; c <= cEnd; c++) {
          if (isFg(c, r)) {
            if (r < lr0) lr0 = r;
            if (r > lr1) lr1 = r;
            if (c < lc0) lc0 = c;
            if (c > lc1) lc1 = c;
          }
        }
      }
      return analyzeBox(lc0, lc1, lr0, lr1);
    };
    leftBox = boundsFor(minCol, valleyCol - 1);
    rightBox = boundsFor(valleyCol + 1, maxCol);
  } else {
    leftBox = analyzeBox(minCol, maxCol, minRow, maxRow);
    rightBox = leftBox;
  }

  let thumbArrangement = 'lateral';
  let thumbVisible = leftBox._raw ? leftBox._raw.boxThumbVisible : true;
  if (isPair) {
    thumbVisible = Boolean(leftBox._raw?.boxThumbVisible || rightBox._raw?.boxThumbVisible);
    const lRaw = leftBox._raw;
    const rRaw = rightBox._raw;
    let medialScore = 0;
    let lateralScore = 0;
    if (thumbVisible) {
      medialScore = (lRaw.rightDrop - lRaw.leftDrop) + (rRaw.leftDrop - rRaw.rightDrop);
      lateralScore = (lRaw.leftDrop - lRaw.rightDrop) + (rRaw.rightDrop - rRaw.leftDrop);
    } else {
      medialScore = (lRaw.rightLowMass - lRaw.leftLowMass) + (rRaw.leftLowMass - rRaw.rightLowMass);
      lateralScore = -medialScore;
    }
    thumbArrangement = medialScore >= lateralScore ? 'medial' : 'lateral';
    const leftBoxThumbSide = thumbArrangement === 'medial' ? 'right' : 'left';
    const rightBoxThumbSide = thumbArrangement === 'medial' ? 'left' : 'right';
    leftBox = leftBox.finalize(leftBoxThumbSide, thumbVisible);
    rightBox = rightBox.finalize(rightBoxThumbSide, thumbVisible);
  }
  const cleanBox = (b) => {
    if (!b || !b.finalize) return b;
    const { _raw, finalize, ...rest } = b;
    return rest;
  };
  leftBox = cleanBox(leftBox);
  rightBox = cleanBox(rightBox);

  const leftHandBox = isPair
    ? (thumbArrangement === 'medial' ? rightBox : leftBox)
    : leftBox;
  const rightHandBox = isPair
    ? (thumbArrangement === 'medial' ? leftBox : rightBox)
    : rightBox;

  // Extract median palm & cuff color from clean interior foreground pixels
  const palmR = [], palmG = [], palmB = [];
  const cuffR = [], cuffG = [], cuffB = [];
  const refBox = rightBox;
  const rTop = Math.round((1 - refBox.vCuffTop) * h);
  const rWrist = Math.round((1 - refBox.vWrist) * h);
  const rKnuckle = Math.round((1 - refBox.vKnuckle) * h);
  const cMid0 = Math.round((refBox.uMin + (refBox.uMax - refBox.uMin) * 0.30) * w);
  const cMid1 = Math.round((refBox.uMin + (refBox.uMax - refBox.uMin) * 0.70) * w);

  for (let r = rTop; r <= rKnuckle; r += 2) {
    for (let c = cMid0; c <= cMid1; c += 2) {
      if (!isFg(c, r)) continue;
      const idx = (r * w + c) * 4;
      if (r <= rWrist) {
        cuffR.push(rgbaData[idx]);
        cuffG.push(rgbaData[idx + 1]);
        cuffB.push(rgbaData[idx + 2]);
      } else {
        palmR.push(rgbaData[idx]);
        palmG.push(rgbaData[idx + 1]);
        palmB.push(rgbaData[idx + 2]);
      }
    }
  }

  const dominantHex = palmR.length
    ? rgbToHex(median(palmR), median(palmG), median(palmB))
    : fallback.dominantHex;
  const cuffHex = cuffR.length
    ? rgbToHex(median(cuffR), median(cuffG), median(cuffB))
    : dominantHex;

  const boxAspect =
    leftHandBox?.boxAspect ??
    rightHandBox?.boxAspect ??
    null;

  return {
    isPair,
    leftBox,
    rightBox,
    leftHandBox,
    rightHandBox,
    thumbArrangement,
    thumbVisible,
    dominantHex,
    cuffHex,
    boxAspect,
  };
}

/**
 * Exact empirical hand & forearm profiles measured from avatar_female_1.glb and avatar_male_1.glb (+X side).
 * Mirroring x -> -x generates the anatomical right hand (-X side).
 */
function getAnatomicalHandSpec(isMale) {
  if (isMale) {
    return {
      forearm: [
        { y: 1.22, cx: 0.326, cz: -0.004, rx: 0.052, rz: 0.055 },
        { y: 1.14, cx: 0.360, cz: 0.002, rx: 0.054, rz: 0.044 },
        { y: 1.09, cx: 0.390, cz: 0.007, rx: 0.046, rz: 0.040 },
        { y: 1.05, cx: 0.418, cz: 0.015, rx: 0.039, rz: 0.035 },
        { y: 1.02, cx: 0.441, cz: 0.021, rx: 0.034, rz: 0.033 },
      ],
      palm: [
        { y: 1.020, cx: 0.441, cz: 0.021, rx: 0.0340, rz: 0.0330 },
        { y: 0.990, cx: 0.458, cz: 0.030, rx: 0.0290, rz: 0.0410 },
        { y: 0.955, cx: 0.465, cz: 0.040, rx: 0.0275, rz: 0.0490 },
        { y: 0.922, cx: 0.478, cz: 0.041, rx: 0.0245, rz: 0.0475 },
        { y: 0.897, cx: 0.483, cz: 0.042, rx: 0.0195, rz: 0.0430 },
      ],
      fingers: [
        // Pinky, Ring, Middle, Index: 4-point dorsal arch trajectories measured from avatar_male_1.glb
        { pts: [[0.483, 0.912, 0.010], [0.484, 0.885, 0.010], [0.480, 0.862, 0.010], [0.474, 0.844, 0.009]], rx: [0.0138, 0.0112, 0.0098, 0.0080], rz: [0.0112, 0.0094, 0.0086, 0.0074] },
        { pts: [[0.486, 0.908, 0.030], [0.488, 0.876, 0.030], [0.484, 0.845, 0.030], [0.476, 0.818, 0.029]], rx: [0.0148, 0.0118, 0.0102, 0.0084], rz: [0.0114, 0.0098, 0.0088, 0.0076] },
        { pts: [[0.488, 0.905, 0.052], [0.491, 0.870, 0.052], [0.486, 0.838, 0.052], [0.479, 0.808, 0.052]], rx: [0.0154, 0.0124, 0.0108, 0.0088], rz: [0.0118, 0.0102, 0.0092, 0.0078] },
        { pts: [[0.487, 0.908, 0.074], [0.493, 0.874, 0.074], [0.490, 0.842, 0.074], [0.486, 0.814, 0.073]], rx: [0.0150, 0.0120, 0.0104, 0.0086], rz: [0.0116, 0.0100, 0.0090, 0.0076] },
      ],
      thumb: {
        pts: [
          [0.458, 0.955, 0.070],
          [0.450, 0.930, 0.100],
          [0.450, 0.910, 0.123],
          [0.452, 0.892, 0.143],
        ],
        rx: [0.0235, 0.0172, 0.0138, 0.0110],
        rz: [0.0230, 0.0168, 0.0132, 0.0106],
      },
      wristY: 1.020,
      knuckleY: 0.897,
    };
  }
  return {
    forearm: [
      { y: 1.16, cx: 0.296, cz: -0.007, rx: 0.032, rz: 0.033 },
      { y: 1.09, cx: 0.315, cz: -0.004, rx: 0.037, rz: 0.035 },
      { y: 1.03, cx: 0.330, cz: 0.002, rx: 0.039, rz: 0.034 },
      { y: 0.98, cx: 0.360, cz: 0.008, rx: 0.033, rz: 0.031 },
      { y: 0.94, cx: 0.388, cz: 0.014, rx: 0.0285, rz: 0.0285 },
    ],
    palm: [
      { y: 0.940, cx: 0.388, cz: 0.014, rx: 0.0285, rz: 0.0285 },
      { y: 0.905, cx: 0.413, cz: 0.021, rx: 0.0245, rz: 0.0355 },
      { y: 0.870, cx: 0.422, cz: 0.026, rx: 0.0235, rz: 0.0425 },
      { y: 0.842, cx: 0.432, cz: 0.026, rx: 0.0215, rz: 0.0420 },
      { y: 0.822, cx: 0.439, cz: 0.023, rx: 0.0175, rz: 0.0375 },
    ],
    fingers: [
      // Pinky, Ring, Middle, Index: 4-point dorsal arch trajectories measured from avatar_female_1.glb
      { pts: [[0.439, 0.838, -0.004], [0.443, 0.814, -0.003], [0.440, 0.794, -0.003], [0.435, 0.777, -0.004]], rx: [0.0118, 0.0094, 0.0082, 0.0068], rz: [0.0096, 0.0080, 0.0072, 0.0062] },
      { pts: [[0.443, 0.834, 0.011], [0.448, 0.802, 0.011], [0.446, 0.774, 0.011], [0.440, 0.748, 0.011]], rx: [0.0128, 0.0102, 0.0088, 0.0074], rz: [0.0100, 0.0084, 0.0076, 0.0066] },
      { pts: [[0.443, 0.831, 0.029], [0.453, 0.796, 0.029], [0.450, 0.766, 0.029], [0.446, 0.738, 0.028]], rx: [0.0134, 0.0108, 0.0094, 0.0078], rz: [0.0104, 0.0088, 0.0078, 0.0068] },
      { pts: [[0.442, 0.835, 0.048], [0.453, 0.802, 0.048], [0.454, 0.774, 0.046], [0.455, 0.748, 0.045]], rx: [0.0132, 0.0106, 0.0092, 0.0076], rz: [0.0102, 0.0086, 0.0076, 0.0066] },
    ],
    thumb: {
      pts: [
        [0.418, 0.878, 0.044],
        [0.406, 0.852, 0.070],
        [0.403, 0.832, 0.092],
        [0.401, 0.814, 0.112],
      ],
      rx: [0.0230, 0.0170, 0.0135, 0.0106],
      rz: [0.0225, 0.0165, 0.0128, 0.0100],
    },
    wristY: 0.940,
    knuckleY: 0.822,
  };
}

/**
 * Studio showcase neutral upright hand spec for Garment Only 360° mode:
 * dorsal backs face camera (+Z), fingers drape with gentle curl & splay,
 * and thumbs either abduct softly (~26°) or tuck/fold neatly underneath onto the inner palm (-lx).
 */
function getStandaloneHandSpec({ tuckedThumb = false } = {}) {
  return {
    forearm: [
      { y: 1.18, cx: 0.0, cz: 0.0, rx: 0.030, rz: 0.035 },
      { y: 1.09, cx: 0.0, cz: 0.0, rx: 0.028, rz: 0.034 },
      { y: 1.01, cx: 0.0, cz: 0.0, rx: 0.026, rz: 0.032 },
      { y: 0.955, cx: 0.0, cz: 0.0, rx: 0.024, rz: 0.031 },
    ],
    palm: [
      { y: 0.955, cx: 0.0, cz: 0.0, rx: 0.024, rz: 0.031 },
      { y: 0.920, cx: 0.0, cz: 0.0, rx: 0.022, rz: 0.037 },
      { y: 0.880, cx: 0.0, cz: 0.0, rx: 0.020, rz: 0.042 },
      { y: 0.850, cx: 0.0, cz: 0.0, rx: 0.018, rz: 0.041 },
      { y: 0.828, cx: 0.0, cz: 0.0, rx: 0.0155, rz: 0.0385 },
    ],
    // In standalone view, local +Z maps across horizontal screen width; organic curl & splay match tailored gloves.
    fingers: [
      { pts: [[0.002, 0.844, -0.026], [0.003, 0.820, -0.028], [0.001, 0.799, -0.030], [-0.003, 0.780, -0.032]], rx: [0.0110, 0.0086, 0.0074, 0.0060], rz: [0.0094, 0.0076, 0.0068, 0.0056] },
      { pts: [[0.003, 0.840, -0.009], [0.004, 0.808, -0.010], [0.001, 0.778, -0.010], [-0.004, 0.750, -0.011]], rx: [0.0124, 0.0096, 0.0082, 0.0068], rz: [0.0104, 0.0084, 0.0076, 0.0064] },
      { pts: [[0.003, 0.838, 0.010], [0.004, 0.804, 0.010], [0.001, 0.772, 0.010], [-0.004, 0.740, 0.010]], rx: [0.0128, 0.0100, 0.0086, 0.0070], rz: [0.0106, 0.0086, 0.0078, 0.0066] },
      { pts: [[0.002, 0.842, 0.028], [0.004, 0.810, 0.029], [0.001, 0.781, 0.031], [-0.003, 0.752, 0.032]], rx: [0.0126, 0.0098, 0.0084, 0.0068], rz: [0.0104, 0.0084, 0.0076, 0.0064] },
    ],
    thumb: tuckedThumb
      ? {
          pts: [
            [-0.010, 0.902, 0.021],
            [-0.022, 0.878, 0.020],
            [-0.027, 0.858, 0.010],
            [-0.025, 0.842, -0.004],
          ],
          rx: [0.0130, 0.0110, 0.0095, 0.0080],
          rz: [0.0140, 0.0120, 0.0105, 0.0085],
        }
      : {
          pts: [
            [0.003, 0.900, 0.028],
            [0.003, 0.870, 0.044],
            [0.002, 0.842, 0.056],
            [0.000, 0.816, 0.065],
          ],
          rx: [0.0180, 0.0135, 0.0112, 0.0088],
          rz: [0.0180, 0.0130, 0.0108, 0.0084],
        },
    wristY: 0.955,
    knuckleY: 0.828,
  };
}

function sampleProfileAtY(profile, y) {
  if (y >= profile[0].y) return profile[0];
  const last = profile[profile.length - 1];
  if (y <= last.y) return last;
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (y <= a.y && y >= b.y) {
      const t = (a.y - y) / Math.max(1e-6, a.y - b.y);
      return {
        y,
        cx: a.cx + (b.cx - a.cx) * t,
        cz: a.cz + (b.cz - a.cz) * t,
        rx: a.rx + (b.rx - a.rx) * t,
        rz: a.rz + (b.rz - a.rz) * t,
      };
    }
  }
  return last;
}

function superellipseCoord(angle, rx, rz, exp) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const p = 2 / exp;
  return [
    Math.sign(c) * Math.pow(Math.abs(c), p) * rx,
    Math.sign(s) * Math.pow(Math.abs(s), p) * rz,
  ];
}

function samplePolyline(pts, radiiX, radiiZ, t) {
  const n = pts.length - 1;
  const scaled = clamp01(t) * n;
  const seg = Math.min(n - 1, Math.floor(scaled));
  const f = scaled - seg;
  const p0 = pts[seg];
  const p1 = pts[seg + 1];
  const pos = [
    p0[0] + (p1[0] - p0[0]) * f,
    p0[1] + (p1[1] - p0[1]) * f,
    p0[2] + (p1[2] - p0[2]) * f,
  ];
  const tx = p1[0] - p0[0];
  const ty = p1[1] - p0[1];
  const tz = p1[2] - p0[2];
  const len = Math.hypot(tx, ty, tz) || 1;
  return {
    pos,
    tan: [tx / len, ty / len, tz / len],
    rx: radiiX[seg] + (radiiX[seg + 1] - radiiX[seg]) * f,
    rz: radiiZ[seg] + (radiiZ[seg + 1] - radiiZ[seg]) * f,
  };
}

/**
 * Builds an articulated pair of 3D gloves (left & right hands) with:
 * - Contoured cuff/forearm sleeve (+ optional 3D ribbed relief & dark interior cuff lining)
 * - Superellipse palm body with closed knuckle web bridge
 * - Articulated 4 fingers + abducted thumb (or open fingerless cuffs / merged mitten pouch)
 * - Clean split-pair photo UV mapping keeping dorsal logos crisp & upright
 */
export function createRealisticGlovesGeometry({
  isMale = false,
  spec = null,
  layout = null,
  layerOffset = 0.0028,
  standalone = false,
  garment = null,
} = {}) {
  const resolvedSpec = spec || resolveGloveSpec(garment || {}, layout);
  const photoLayout = layout || extractGlovePhotoLayout(null, 0, 0);
  const measuredBoxAspect =
    photoLayout?.leftHandBox?.boxAspect ??
    photoLayout?.rightHandBox?.boxAspect ??
    photoLayout?.boxAspect ??
    null;
  let effectiveCuffLengthM = resolvedSpec.cuffLengthM;
  if (Number.isFinite(measuredBoxAspect) && measuredBoxAspect > 0) {
    const scaledCuff = Math.max(0.035, Math.min(0.24, 0.035 + (measuredBoxAspect - 1.85) * 0.068));
    effectiveCuffLengthM = resolvedSpec.style === 'opera'
      ? Math.max(0.18, scaledCuff)
      : scaledCuff;
  }
  const tuckedThumb = standalone && photoLayout.thumbVisible === false;
  const handSpec = standalone
    ? getStandaloneHandSpec({ tuckedThumb })
    : getAnatomicalHandSpec(isMale);
  const maxAllowedCuffY = effectiveCuffLengthM > 0.20
    ? Math.max(handSpec.forearm[0].y, handSpec.wristY + effectiveCuffLengthM)
    : handSpec.forearm[0].y;

  const verts = [];
  const uvs = [];
  const deformWeights = [];
  const outerIndices = [];
  const liningIndices = [];

  const pushTri = (idxArr, a, b, c) => {
    idxArr.push(a, b, c);
  };

  const buildOneGlove = (hand) => {
    // hand = 'left' (anatomical LEFT hand, +X on avatar) or 'right' (anatomical RIGHT hand, -X on avatar)
    const isLeftHand = hand === 'left';
    const handSign = isLeftHand ? +1 : -1;
    const box = isLeftHand
      ? (photoLayout.leftHandBox || photoLayout.leftBox)
      : (photoLayout.rightHandBox || photoLayout.rightBox);
    const vTip = box.vTip;
    const vKnuckle = box.vKnuckle;
    const vWrist = box.vWrist;
    const vCuffTop = box.vCuffTop;
    const [safeU0, safeU1] = box.palmSafeU;

    // Anatomical right hand mirrors +X -> -X (avatar) or (+lx,+lz)->(+lz,+lx) (standalone), reversing handedness.
    const flipWinding = !isLeftHand;
    const pushOutwardTri = (idxArr, a, b, c) => {
      if (flipWinding) {
        pushTri(idxArr, a, c, b);
      } else {
        pushTri(idxArr, a, b, c);
      }
    };

    const isMedialFlatLay = photoLayout.thumbArrangement === 'medial';
    const standalonePosSign = isMedialFlatLay
      ? (isLeftHand ? +1 : -1)
      : (isLeftHand ? -1 : +1);

    const transformPt = (lx, ly, lz) => {
      if (standalone) {
        // Dorsal (+lx) faces camera (+Z); left hand keeps index (+lz) toward -X, right hand toward +X.
        const tilt = standalonePosSign * 0.04;
        const xCentered = standalonePosSign * 0.088;
        const sx = isLeftHand ? -lz : lz;
        const sz = lx;
        const dy = ly - 0.88;
        const tx = sx * Math.cos(tilt) - dy * Math.sin(tilt);
        const ty = sx * Math.sin(tilt) + dy * Math.cos(tilt) + 0.88;
        return [xCentered + tx, ty, sz + 0.02];
      }
      return [handSign * lx, ly, lz];
    };

    const emitVertex = (lx, ly, lz, u, v, weight = 1.0) => {
      const [wx, wy, wz] = transformPt(lx, ly, lz);
      verts.push(wx, wy, wz);
      uvs.push(clamp01(u), clamp01(v));
      deformWeights.push(weight);
      return verts.length / 3 - 1;
    };

    // Map dorsal vs palmar surface cleanly without repeating side logos inside the palm,
    // keeping readable text forward on BOTH hands and clamping strictly inside per-row foreground spans.
    const rowSpans = Array.isArray(box.rowSpans) ? box.rowSpans : null;
    const indexAtUMin = box.thumbSide === 'left';
    const getRowSpanAtV = (v) => {
      if (!rowSpans || !rowSpans.length) return [box.uMin, box.uMax];
      const fracDown = clamp01((vCuffTop - v) / Math.max(1e-4, vCuffTop - vKnuckle));
      const idx = Math.min(rowSpans.length - 1, Math.max(0, Math.round(fracDown * (rowSpans.length - 1))));
      return rowSpans[idx];
    };
    const mapSurfaceU = (cosDorsal, theta, v) => {
      const sOrdered = indexAtUMin ? 0.5 + 0.5 * Math.cos(theta) : 0.5 - 0.5 * Math.cos(theta);
      const s = clamp01(sOrdered);
      const [rowU0, rowU1] = getRowSpanAtV(v);
      if (cosDorsal >= -0.05) {
        return rowU0 + s * (rowU1 - rowU0);
      }
      // Interior clean fabric swatch across palm inward face (no mirrored logos)
      const c0 = Math.max(rowU0, safeU0);
      const c1 = Math.min(rowU1, safeU1);
      return c1 > c0 ? c0 + s * (c1 - c0) : (rowU0 + rowU1) * 0.5;
    };

    const cuffTopY = Math.min(
      maxAllowedCuffY,
      handSpec.wristY + effectiveCuffLengthM
    );
    const wristY = handSpec.wristY;
    const knuckleY = handSpec.knuckleY;
    const clear = Math.max(0.0028, layerOffset + 0.0008);

    // ─── 1. WRIST CUFF / FOREARM SLEEVE + PALM SHELL ───
    const cuffRings = (resolvedSpec.style === 'opera' || effectiveCuffLengthM > 0.13) ? 14 : 7;
    const palmRings = 8;
    const nCirc = 28;
    const shellRows = [];

    for (let i = 0; i <= cuffRings + palmRings; i++) {
      const isCuff = i <= cuffRings;
      let y;
      let sSlice;
      const tp = isCuff ? 0 : (i - cuffRings) / palmRings;
      if (isCuff) {
        const tc = i / cuffRings; // 0 = cuff top, 1 = wrist crease
        y = cuffTopY - tc * (cuffTopY - wristY);
        sSlice = sampleProfileAtY(handSpec.forearm, y);
      } else {
        y = wristY - tp * (wristY - knuckleY);
        sSlice = sampleProfileAtY(handSpec.palm, y);
      }

      const superExp = isCuff
        ? 2.02
        : 2.02 + tp * 0.28; // natural rounded anatomical palm contour without boxy horizontal corners

      // Anatomical thenar web bulge on the anterior (+Z) palm where the thumb muscle emerges
      const thenarAmp = standalone && tuckedThumb ? 0.005 : (isMale ? 0.017 : 0.016);
      const thenarLobe = !isCuff
        ? thenarAmp * Math.sin(Math.pow(tp, 0.72) * Math.PI * 0.85)
        : 0;

      // Rolled cuff lip flare at top edge + delicate vertical ribbing on knit cuffs
      const tcNorm = isCuff ? i / cuffRings : 1.0;
      const topRoll = isCuff && tcNorm < 0.12 ? 0.0016 * (1 - tcNorm / 0.12) : 0;
      const ribDepth = isCuff && resolvedSpec.hasRibbedCuff ? 0.0013 * Math.sin(tcNorm * Math.PI) : 0;
      const vPhoto = isCuff
        ? vCuffTop - (i / cuffRings) * (vCuffTop - vWrist)
        : vWrist - tp * (vWrist - vKnuckle);
      const rxBlend = !isCuff && tp > 0.72 ? 1 - 0.10 * ((tp - 0.72) / 0.28) : 1.0;
      const archStrength = !isCuff && tp > 0.65 ? ((tp - 0.65) / 0.35) * 0.007 : 0;

      const ring = [];
      for (let j = 0; j <= nCirc; j++) {
        const uRing = j / nCirc;
        // theta = 0 faces -Z (pinky), PI/2 faces +X (dorsal outward), PI faces +Z (index/thumb), 3PI/2 faces -X (palmar)
        const theta = uRing * 2 * Math.PI;
        const cosDorsal = Math.sin(theta); // +1 on dorsal (+lx), -1 on palmar (-lx)
        const ribOffset = ribDepth > 0 ? ribDepth * Math.cos(theta * 18) : 0;
        const pad = clear + topRoll + ribOffset;

        // Swap (sin->lx, -cos->lz) or superellipse in (sin(theta), -cos(theta)):
        const baseAngle = theta - Math.PI * 0.5;
        const [ox, oz] = superellipseCoord(
          baseAngle,
          sSlice.rx * rxBlend + pad,
          sSlice.rz + pad,
          superExp
        );
        // Smooth +Z extension strictly on the anterior thumb side (oz > 0)
        const antFactor = oz > 0 ? Math.pow(oz / Math.max(1e-4, sSlice.rz + pad), 1.5) : 0;
        const thenarZ = thenarLobe * antFactor;
        // Contour knuckle edge asymmetrically: higher on pinky (-Z) and index (+Z) edges, lowest over middle metacarpal
        const archY = archStrength > 0 ? archStrength * Math.pow(Math.cos(theta), 2) : 0;
        const uPhoto = mapSurfaceU(cosDorsal, theta, vPhoto);
        ring.push(emitVertex(sSlice.cx + ox, y + archY, sSlice.cz + oz + thenarZ, uPhoto, vPhoto));
      }
      shellRows.push(ring);
    }

    // Wind outer cuff & palm triangles strictly outward regardless of left/right side mirror
    for (let i = 0; i < shellRows.length - 1; i++) {
      for (let j = 0; j < nCirc; j++) {
        const a = shellRows[i][j];
        const b = shellRows[i][j + 1];
        const c = shellRows[i + 1][j];
        const d = shellRows[i + 1][j + 1];
        pushOutwardTri(outerIndices, a, b, c);
        pushOutwardTri(outerIndices, b, d, c);
      }
    }

    // ─── 1b. ROLLED INNER CUFF LINING WALL (materialIndex = 1) ───
    const topProfile = sampleProfileAtY(handSpec.forearm, cuffTopY);
    const liningDepth = Math.min(0.028, effectiveCuffLengthM * 0.5);
    const innerTopR = [];
    const innerBotR = [];
    const botProfile = sampleProfileAtY(handSpec.forearm, cuffTopY - liningDepth);
    for (let j = 0; j <= nCirc; j++) {
      const theta = (j / nCirc) * 2 * Math.PI;
      const baseAngle = theta - Math.PI * 0.5;
      const [ox0, oz0] = superellipseCoord(baseAngle, topProfile.rx + clear * 0.45, topProfile.rz + clear * 0.45, 2.05);
      const [ox1, oz1] = superellipseCoord(baseAngle, botProfile.rx + clear * 0.35, botProfile.rz + clear * 0.35, 2.05);
      innerTopR.push(emitVertex(topProfile.cx + ox0, cuffTopY, topProfile.cz + oz0, 0.5, 0.5));
      innerBotR.push(emitVertex(botProfile.cx + ox1, cuffTopY - liningDepth, botProfile.cz + oz1, 0.5, 0.5));
    }
    const outerRim = shellRows[0];
    for (let j = 0; j < nCirc; j++) {
      // Connect outer cuff top rim -> inner top rim -> inner bottom lining (inward normals)
      const o0 = outerRim[j], o1 = outerRim[j + 1];
      const i0 = innerTopR[j], i1 = innerTopR[j + 1];
      const b0 = innerBotR[j], b1 = innerBotR[j + 1];
      pushOutwardTri(liningIndices, o0, i0, o1);
      pushOutwardTri(liningIndices, o1, i0, i1);
      pushOutwardTri(liningIndices, i0, b0, i1);
      pushOutwardTri(liningIndices, i1, b0, b1);
    }

    // ─── 1c. KNUCKLE WEB BRIDGE CAP (closes palm bottom smoothly across finger bases) ───
    const knuckleRing = shellRows[shellRows.length - 1];
    const halfSpan = Math.floor(nCirc / 2);
    for (let j = 0; j < halfSpan; j++) {
      // Stitch front-dorsal side (0..halfSpan) to opposite back-palmar side (nCirc..halfSpan)
      const a = knuckleRing[j];
      const b = knuckleRing[j + 1];
      const d = knuckleRing[nCirc - j];
      const c = knuckleRing[nCirc - j - 1];
      if (j === 0) {
        pushOutwardTri(outerIndices, a, b, c);
      } else if (j === halfSpan - 1) {
        pushOutwardTri(outerIndices, a, b, d);
      } else {
        pushOutwardTri(outerIndices, a, b, c);
        pushOutwardTri(outerIndices, a, c, d);
      }
    }

    // ─── Helper: build a smooth curved digit tube + tip dome OR open fingerless rim ───
    const buildDigitTube = (digit, fingerSpan, isFingerlessOpen, openCutT, vStart = vKnuckle, vEnd = vTip) => {
      const nSeg = isFingerlessOpen ? 5 : 10;
      const nRadial = 18;
      const tipCapRings = isFingerlessOpen ? 0 : 4;
      const maxT = isFingerlessOpen ? openCutT : 1.0;
      const fU0 = Array.isArray(fingerSpan) ? fingerSpan[0] : clamp01((fingerSpan ?? ((box.uMin + box.uMax) * 0.5)) - 0.025);
      const fU1 = Array.isArray(fingerSpan) ? fingerSpan[1] : clamp01((fingerSpan ?? ((box.uMin + box.uMax) * 0.5)) + 0.025);
      const fUMid = (fU0 + fU1) * 0.5;
      const mapDigitU = (ca, sa) => {
        const sOrdered = indexAtUMin ? 0.5 - 0.5 * sa : 0.5 + 0.5 * sa;
        const s = clamp01(sOrdered);
        return fU0 + s * (fU1 - fU0);
      };

      // Build stable initial normal perpendicular to tangent
      const baseTan = samplePolyline(digit.pts, digit.rx, digit.rz, 0).tan;
      // Reference +X local dorsal vector projected perpendicular to tangent
      const dotX = baseTan[0];
      let n1 = [1 - dotX * baseTan[0], -dotX * baseTan[1], -dotX * baseTan[2]];
      const n1L = Math.hypot(n1[0], n1[1], n1[2]) || 1;
      n1 = [n1[0] / n1L, n1[1] / n1L, n1[2] / n1L];

      const rings = [];
      for (let i = 0; i <= nSeg; i++) {
        const frac = i / nSeg;
        const t = frac * maxT;
        const { pos, tan, rx, rz } = samplePolyline(digit.pts, digit.rx, digit.rz, t);

        // Gram-Schmidt parallel transport of dorsal axis n1
        const d = n1[0] * tan[0] + n1[1] * tan[1] + n1[2] * tan[2];
        n1 = [n1[0] - d * tan[0], n1[1] - d * tan[1], n1[2] - d * tan[2]];
        const nl = Math.hypot(n1[0], n1[1], n1[2]) || 1;
        n1 = [n1[0] / nl, n1[1] / nl, n1[2] / nl];
        // n2 = tan x n1
        const n2 = [
          tan[1] * n1[2] - tan[2] * n1[1],
          tan[2] * n1[0] - tan[0] * n1[2],
          tan[0] * n1[1] - tan[1] * n1[0],
        ];

        const vPhoto = vStart - t * (vStart - vEnd);
        const rPad = clear * 0.85;
        const ring = [];
        for (let j = 0; j <= nRadial; j++) {
          const ang = (j / nRadial) * 2 * Math.PI;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const px = pos[0] + (rx + rPad) * ca * n1[0] + (rz + rPad) * sa * n2[0];
          const py = pos[1] + (rx + rPad) * ca * n1[1] + (rz + rPad) * sa * n2[1];
          const pz = pos[2] + (rx + rPad) * ca * n1[2] + (rz + rPad) * sa * n2[2];
          ring.push(emitVertex(px, py, pz, mapDigitU(ca, sa), vPhoto));
        }
        rings.push({ ring, pos, tan, n1: [...n1], n2, rx: rx + rPad, rz: rz + rPad });
      }

      for (let i = 0; i < rings.length - 1; i++) {
        const rA = rings[i].ring;
        const rB = rings[i + 1].ring;
        for (let j = 0; j < nRadial; j++) {
          const a = rA[j], b = rA[j + 1];
          const c = rB[j], d = rB[j + 1];
          pushOutwardTri(outerIndices, a, b, c);
          pushOutwardTri(outerIndices, b, d, c);
        }
      }

      const endState = rings[rings.length - 1];
      if (isFingerlessOpen) {
        // Rolled open finger cuff lining inside distal opening
        const lipDepth = 0.008;
        const inRing = [];
        for (let j = 0; j <= nRadial; j++) {
          const ang = (j / nRadial) * 2 * Math.PI;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const px = endState.pos[0] - endState.tan[0] * lipDepth + (endState.rx * 0.78) * ca * endState.n1[0] + (endState.rz * 0.78) * sa * endState.n2[0];
          const py = endState.pos[1] - endState.tan[1] * lipDepth + (endState.rx * 0.78) * ca * endState.n1[1] + (endState.rz * 0.78) * sa * endState.n2[1];
          const pz = endState.pos[2] - endState.tan[2] * lipDepth + (endState.rx * 0.78) * ca * endState.n1[2] + (endState.rz * 0.78) * sa * endState.n2[2];
          inRing.push(emitVertex(px, py, pz, 0.5, 0.5));
        }
        for (let j = 0; j < nRadial; j++) {
          const o0 = endState.ring[j], o1 = endState.ring[j + 1];
          const i0 = inRing[j], i1 = inRing[j + 1];
          pushOutwardTri(liningIndices, o0, i0, o1);
          pushOutwardTri(liningIndices, o1, i0, i1);
        }
      } else {
        // Smooth rounded elliptical fingertip dome
        let prevRing = endState.ring;
        const domeLen = Math.max(endState.rx, endState.rz) * 1.15;
        for (let c = 1; c < tipCapRings; c++) {
          const phi = (c / tipCapRings) * (Math.PI * 0.5);
          const radScale = Math.cos(phi);
          const axAdvance = Math.sin(phi) * domeLen;
          const capRing = [];
          for (let j = 0; j <= nRadial; j++) {
            const ang = (j / nRadial) * 2 * Math.PI;
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const px = endState.pos[0] + endState.tan[0] * axAdvance + endState.rx * radScale * ca * endState.n1[0] + endState.rz * radScale * sa * endState.n2[0];
            const py = endState.pos[1] + endState.tan[1] * axAdvance + endState.rx * radScale * ca * endState.n1[1] + endState.rz * radScale * sa * endState.n2[1];
            const pz = endState.pos[2] + endState.tan[2] * axAdvance + endState.rx * radScale * ca * endState.n1[2] + endState.rz * radScale * sa * endState.n2[2];
            capRing.push(emitVertex(px, py, pz, mapDigitU(ca, sa * radScale), vEnd));
          }
          for (let j = 0; j < nRadial; j++) {
            const a = prevRing[j], b = prevRing[j + 1];
            const k = capRing[j], d = capRing[j + 1];
            pushOutwardTri(outerIndices, a, b, k);
            pushOutwardTri(outerIndices, b, d, k);
          }
          prevRing = capRing;
        }
        const tipV = emitVertex(
          endState.pos[0] + endState.tan[0] * domeLen,
          endState.pos[1] + endState.tan[1] * domeLen,
          endState.pos[2] + endState.tan[2] * domeLen,
          fUMid,
          vEnd
        );
        for (let j = 0; j < nRadial; j++) {
          pushOutwardTri(outerIndices, prevRing[j], prevRing[j + 1], tipV);
        }
      }
    };

    // ─── 2. FINGERS (4 Individual Fingers OR Mitten Pouch) ───
    if (resolvedSpec.style === 'mittens') {
      // Sculpted rounded mitten finger-pouch enclosing all 4 fingers cleanly
      const mittenDepth = isMale ? 0.090 : 0.086;
      const baseSlice = sampleProfileAtY(handSpec.palm, knuckleY + 0.004);
      const nMittRings = 7;
      const mRows = [];
      for (let i = 0; i <= nMittRings; i++) {
        const tm = i / nMittRings;
        const profile = Math.sqrt(Math.max(0.02, 1 - Math.pow(tm, 2.3)));
        const y = knuckleY + 0.004 - tm * mittenDepth;
        const rx = Math.max(0.004, (baseSlice.rx + clear) * (0.25 + 0.75 * profile));
        const rz = Math.max(0.004, (baseSlice.rz + clear) * (0.20 + 0.80 * profile));
        const cx = baseSlice.cx + (isMale ? -0.002 : 0.004) * tm;
        const cz = baseSlice.cz;
        const vPhoto = vKnuckle - tm * (vKnuckle - vTip);
        const ring = [];
        for (let j = 0; j <= nCirc; j++) {
          const theta = (j / nCirc) * 2 * Math.PI;
          const baseAngle = theta - Math.PI * 0.5;
          const [ox, oz] = superellipseCoord(baseAngle, rx, rz, 2.4);
          const uPhoto = mapSurfaceU(Math.sin(theta), theta, vPhoto);
          ring.push(emitVertex(cx + ox, y, cz + oz, uPhoto, vPhoto));
        }
        mRows.push(ring);
      }
      for (let i = 0; i < mRows.length - 1; i++) {
        for (let j = 0; j < nCirc; j++) {
          const a = mRows[i][j], b = mRows[i][j + 1];
          const c = mRows[i + 1][j], d = mRows[i + 1][j + 1];
          pushOutwardTri(outerIndices, a, b, c);
          pushOutwardTri(outerIndices, b, d, c);
        }
      }
      const mittApex = emitVertex(
        baseSlice.cx + (isMale ? -0.002 : 0.004),
        knuckleY - mittenDepth - 0.005,
        baseSlice.cz,
        (box.uMin + box.uMax) * 0.5,
        vTip
      );
      const lastMittRing = mRows[mRows.length - 1];
      for (let j = 0; j < nCirc; j++) {
        pushOutwardTri(outerIndices, lastMittRing[j], lastMittRing[j + 1], mittApex);
      }
    } else {
      const isFingerless = resolvedSpec.style === 'fingerless';
      for (let fi = 0; fi < handSpec.fingers.length; fi++) {
        buildDigitTube(
          handSpec.fingers[fi],
          box.fingerSpans?.[fi] ?? box.fingerUs[fi],
          isFingerless,
          0.36
        );
      }
    }

    // ─── 3. THUMB (abducted forward +Z on avatar / splayed or palmarly tucked in standalone) ───
    const thumbOpen = resolvedSpec.style === 'fingerless' && !(standalone && tuckedThumb);
    const hiddenThumb = photoLayout.thumbVisible === false;
    const thumbVStart = hiddenThumb ? vWrist - (vWrist - vKnuckle) * 0.25 : vKnuckle;
    const thumbVEnd = hiddenThumb ? vKnuckle + (vWrist - vKnuckle) * 0.12 : vTip;
    buildDigitTube(
      handSpec.thumb,
      box.fingerSpans?.[4] ?? box.fingerUs?.[4] ?? box.palmSafeU ?? box.uMax,
      thumbOpen,
      0.44,
      thumbVStart,
      thumbVEnd
    );
  };

  buildOneGlove('left');  // Anatomical LEFT hand (+X on avatar)
  buildOneGlove('right'); // Anatomical RIGHT hand (-X on avatar)

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('deformWeight', new THREE.Float32BufferAttribute(deformWeights, 1));
  geo.setIndex([...outerIndices, ...liningIndices]);
  geo.addGroup(0, outerIndices.length, 0);
  geo.addGroup(outerIndices.length, liningIndices.length, 1);
  geo.computeVertexNormals();
  geo.userData.gloveStyle = resolvedSpec.style;
  geo.userData.gloveCuffLengthM = Number(effectiveCuffLengthM.toFixed(4));
  geo.userData.gloveCuffTopY = Math.min(maxAllowedCuffY, handSpec.wristY + effectiveCuffLengthM);
  return geo;
}
