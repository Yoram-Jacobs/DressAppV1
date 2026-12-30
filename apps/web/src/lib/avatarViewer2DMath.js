/**
 * Pure 2D garment topography, slot-layout & shoulder-line math (`avatarViewer2DMath.js`).
 *
 * Extracted verbatim as a React-free, DOM-free acyclic leaf module from
 * `AvatarViewer2D.jsx` (ADR-0046). Re-exported from `AvatarViewer2D.jsx` so all
 * existing callers and tests keep identical imports.
 */
import { isSleevelessVestText } from './garmentClassifier';

export const FITTED_AVATAR_SLOTS = new Set(['dress', 'top', 'mid_layer', 'bottom', 'outerwear', 'shoes', 'garter', 'socks']);

export function isSleevelessVestGarment(garment) {
  if (!garment) return false;
  const txt = `${garment.name || ''} ${garment.title || ''} ${garment.sub_category || ''} ${garment.item_type || ''} ${garment.category || ''}`;
  return isSleevelessVestText(txt);
}

// ─── Dynamic Anatomical Topography Helpers ───
export function getBottomTopography(garment) {
  if (!garment) return { classes: 'top-[40.0%] left-1/2 w-[68%] h-[53%] z-[14]', align: 'object-top' };
  const text = `${garment.sub_category || ''} ${garment.item_type || ''} ${garment.name || ''} ${garment.category || ''}`.toLowerCase();

  // 1. Bikini bottom / Swim briefs / Underwear
  if (
    text.includes('bikini') ||
    text.includes('swim_brief') ||
    text.includes('brief') ||
    text.includes('thong') ||
    text.includes('תחתונים') ||
    text.includes('ביקיני') ||
    (text.includes('swim') && text.includes('bottom')) ||
    (text.includes('ים') && text.includes('תחתון'))
  ) {
    return {
      classes: 'top-[41.0%] left-1/2 w-[54%] h-[16%] z-[14]',
      align: 'object-top'
    };
  }

  // 2. Mini Skirt / Skort
  if (
    text.includes('mini_skirt') ||
    text.includes('skort') ||
    text.includes('חצאית מכנס') ||
    (text.includes('skirt') && text.includes('mini')) ||
    text.includes('חצאית מיני') ||
    text.includes('חצאית_מיני')
  ) {
    return {
      classes: 'top-[40.0%] left-1/2 w-[66%] h-[20%] z-[14]',
      align: 'object-top'
    };
  }

  // 2b. Biker shorts
  if (text.includes('biker short') || text.includes('bike short') || text.includes('cycling short') || text.includes('טייץ קצר')) {
    return {
      classes: 'top-[40.0%] left-1/2 w-[60%] h-[24%] z-[14]',
      align: 'object-top'
    };
  }

  // 2c. Palazzo pants (wide floor-sweeping)
  if (text.includes('palazzo') || text.includes('פלאצו')) {
    return {
      classes: 'top-[40.0%] left-1/2 w-[78%] h-[55%] z-[14]',
      align: 'object-top'
    };
  }

  // 3. Shorts / Swim Trunks / Running Shorts / Boxers
  if (
    text.includes('short') ||
    text.includes('trunk') ||
    text.includes('boxer') ||
    text.includes('שורט') ||
    text.includes('קצרים') ||
    text.includes('מכנסי ים') ||
    text.includes('מכנסי_ים') ||
    text.includes('שמכנסי ריצה')
  ) {
    if (text.includes('bermuda') || text.includes('ברמודה') || text.includes('knee')) {
      return {
        classes: 'top-[40.0%] left-1/2 w-[64%] h-[32%] z-[14]',
        align: 'object-top'
      };
    }
    return {
      classes: 'top-[40.0%] left-1/2 w-[64%] h-[25%] z-[14]',
      align: 'object-top'
    };
  }

  // 4. Maxi Skirt
  if (
    text.includes('maxi_skirt') ||
    (text.includes('skirt') && (text.includes('maxi') || text.includes('long'))) ||
    text.includes('חצאית מקסי') ||
    text.includes('חצאית_מקסי') ||
    text.includes('חצאית ארוכה')
  ) {
    return {
      classes: 'top-[40.0%] left-1/2 w-[74%] h-[52%] z-[14]',
      align: 'object-top'
    };
  }

  // 5. Midi Skirt / Pencil / Pleated / A-Line / General Skirts
  if (
    text.includes('skirt') ||
    text.includes('חצאית') ||
    text.includes('تنورة') ||
    text.includes('юбк') ||
    text.includes('falda') ||
    text.includes('jupe')
  ) {
    return {
      classes: 'top-[40.0%] left-1/2 w-[70%] h-[36%] z-[14]',
      align: 'object-top'
    };
  }

  // 6. Cropped / Capri / Culottes / 3/4 Pants
  if (
    text.includes('capri') ||
    text.includes('cropped') ||
    text.includes('culotte') ||
    text.includes('3/4') ||
    text.includes('קפרי') ||
    text.includes('שבע שמיניות')
  ) {
    return {
      classes: 'top-[40.0%] left-1/2 w-[66%] h-[42%] z-[14]',
      align: 'object-top'
    };
  }

  // 7. Full Pants / Trousers / Jeans / Leggings / Sweatpants (Default)
  // Waistband locked at natural waistline (top-[40.0%]) with object-top
  return {
    classes: 'top-[40.0%] left-1/2 w-[68%] h-[53%] z-[14]',
    align: 'object-top'
  };
}

export function isStraplessGarment(garment) {
  if (!garment) return false;
  const text = `${garment.sub_category || ''} ${garment.item_type || ''} ${garment.name || ''} ${garment.category || ''}`.toLowerCase();
  return (
    text.includes('strapless') ||
    text.includes('tube_top') ||
    text.includes('tube top') ||
    text.includes('tube_dress') ||
    text.includes('tube dress') ||
    text.includes('bandeau') ||
    text.includes('סטרפלס') ||
    text.includes('חולצת_צינור') ||
    text.includes('חולצת צינור') ||
    text.includes('שמלת_צינור') ||
    text.includes('שמלת צינור') ||
    text.includes('בנדו') ||
    text.includes('بدون حمالات') ||
    text.includes('سترابلس') ||
    text.includes('без бретелей') ||
    text.includes('trägerlos') ||
    text.includes('sin tirantes') ||
    text.includes('sans bretelles')
  );
}

export function getDressTopography(garment) {
  if (!garment) return { classes: 'top-[22.5%] left-1/2 w-[78%] h-[62%] z-[20] drop-shadow-lg', align: 'object-top' };
  const text = `${garment.sub_category || ''} ${garment.item_type || ''} ${garment.name || ''} ${garment.category || ''}`.toLowerCase();

  // Strapless dresses / jumpsuits anchored lower at bust line (strapless garments excluded from shoulder anchor)
  if (isStraplessGarment(garment)) {
    return {
      classes: 'top-[32.0%] left-1/2 w-[76%] h-[54%] z-[20] drop-shadow-lg',
      align: 'object-top'
    };
  }

  // 1. One-Piece Swimsuit / Bodysuit / Monokini
  if (
    text.includes('one_piece') ||
    text.includes('swimsuit') ||
    text.includes('bathing_suit') ||
    text.includes('swimwear') ||
    text.includes('monokini') ||
    text.includes('bodysuit') ||
    text.includes('בגד ים שלם') ||
    text.includes('בגד_ים_שלם') ||
    text.includes('בגדי ים שלמים') ||
    text.includes('слитн_купальник') ||
    text.includes('купальник') ||
    (text.includes('בגד ים') && !text.includes('שני חלקים') && !text.includes('ביקיני'))
  ) {
    return {
      classes: 'top-[22.5%] left-1/2 w-[66%] h-[36%] z-[20] drop-shadow-lg',
      align: 'object-top'
    };
  }

  // 2. Mini Dress
  if (
    text.includes('mini_dress') ||
    (text.includes('dress') && text.includes('mini')) ||
    text.includes('שמלת מיני') ||
    text.includes('שמלת_מיני') ||
    text.includes('שמלה קצרה')
  ) {
    return {
      classes: 'top-[22.5%] left-1/2 w-[76%] h-[46%] z-[20] drop-shadow-lg',
      align: 'object-top'
    };
  }

  // 3. Maxi Dress / Ball Gown / Evening Gown / Mermaid / Full-body Jumpsuit / Galabia / Thobe / Kaftan
  if (
    text.includes('maxi_dress') ||
    (text.includes('dress') && (text.includes('maxi') || text.includes('long'))) ||
    text.includes('ball gown') ||
    text.includes('ballgown') ||
    text.includes('mermaid') ||
    text.includes('fishtail') ||
    text.includes('gown') ||
    text.includes('evening_dress') ||
    text.includes('evening dress') ||
    text.includes('jumpsuit') ||
    text.includes('אוברול') ||
    text.includes('גלבייה') ||
    text.includes('galabiya') ||
    text.includes('galabia') ||
    text.includes('jalabiya') ||
    text.includes('thobe') ||
    text.includes('kandura') ||
    text.includes('dishdasha') ||
    text.includes('abaya') ||
    text.includes('saree') ||
    text.includes('sari') ||
    text.includes('kurta set') ||
    text.includes('kurta pyjama') ||
    text.includes('business suit') ||
    text.includes('three-piece suit') ||
    text.includes('kaftan') ||
    text.includes('caftan') ||
    text.includes('שמלת נשף') ||
    text.includes('שמלת בת ים') ||
    text.includes('שמלת מקסי') ||
    text.includes('שמלת_מקסי') ||
    text.includes('שמלת ערב') ||
    text.includes('שמלת_ערב') ||
    text.includes('שמלה ארוכה')
  ) {
    return {
      classes: 'top-[22.5%] left-1/2 w-[88%] h-[74%] z-[20] drop-shadow-lg',
      align: 'object-top'
    };
  }

  // 4. Midi Dress (Default)
  return {
    classes: 'top-[22.5%] left-1/2 w-[78%] h-[62%] z-[20] drop-shadow-lg',
    align: 'object-top'
  };
}

export function getTopTopography(garment, hasOuterwear = false) {
  if (!garment) {
    return {
      classes: hasOuterwear
        ? 'top-[23.0%] left-1/2 w-[70%] h-[33%] z-[20]'
        : 'top-[23.0%] left-1/2 w-[76%] h-[33%] z-[20]',
      align: 'object-top'
    };
  }
  const text = `${garment.sub_category || ''} ${garment.item_type || ''} ${garment.name || ''} ${garment.category || ''}`.toLowerCase();

  // Strapless top anchored at chest/bust line (strapless garments excluded from shoulder anchor)
  if (isStraplessGarment(garment)) {
    return {
      classes: hasOuterwear
        ? 'top-[32.0%] left-1/2 w-[68%] h-[18%] z-[20]'
        : 'top-[32.0%] left-1/2 w-[72%] h-[18%] z-[20]',
      align: 'object-top'
    };
  }

  // 1. Crop tops, sports bras, bralettes, corsets, bustiers, bikini tops
  if (
    text.includes('crop') ||
    text.includes('sports_bra') ||
    text.includes('bralette') ||
    text.includes('ברלט') ||
    text.includes('bikini_top') ||
    text.includes('חזיית ספורט') ||
    text.includes('חזיית_ספורט') ||
    text.includes('קרופ') ||
    text.includes('חולצת בטן') ||
    text.includes('גופיית בטן')
  ) {
    return {
      classes: hasOuterwear
        ? 'top-[23.0%] left-1/2 w-[68%] h-[18%] z-[20]'
        : 'top-[23.0%] left-1/2 w-[72%] h-[18%] z-[20]',
      align: 'object-top'
    };
  }

  if (text.includes('corset') || text.includes('bustier') || text.includes('מחוך') || text.includes('בוסטייה')) {
    return {
      classes: hasOuterwear
        ? 'top-[25.5%] left-1/2 w-[64%] h-[22%] z-[20]'
        : 'top-[25.5%] left-1/2 w-[68%] h-[22%] z-[20]',
      align: 'object-top'
    };
  }

  // 2. Longline tops, Kurtas, Tunics, Galabiyas, Thobes, Kaftans
  if (
    text.includes('kurta') ||
    text.includes('tunic') ||
    text.includes('longline') ||
    text.includes('קפטאן') ||
    text.includes('גלבייה') ||
    text.includes('טוניקה') ||
    text.includes('thobe') ||
    text.includes('ת\'וב') ||
    (text.includes('long') && (text.includes('shirt') || text.includes('top')))
  ) {
    return {
      classes: hasOuterwear
        ? 'top-[23.0%] left-1/2 w-[74%] h-[48%] z-[20]'
        : 'top-[23.0%] left-1/2 w-[78%] h-[48%] z-[20]',
      align: 'object-top'
    };
  }

  // 3. Vests / Waistcoats
  if (isSleevelessVestText(text)) {
    return {
      classes: hasOuterwear
        ? 'top-[23.0%] left-1/2 w-[70%] h-[30%] z-[20]'
        : 'top-[23.0%] left-1/2 w-[74%] h-[30%] z-[20]',
      align: 'object-top'
    };
  }

  // 4. Standard Top (Default: shirts, t-shirts, sweaters, hoodies, polos)
  // Anchored at base of neck at top-[23.0%], rests on shoulders (y=24.9%). When outerwear is worn, width 52% to stay inside outerwear
  return {
    classes: hasOuterwear
      ? 'top-[23.0%] left-1/2 w-[52%] h-[33%] z-[20]'
      : 'top-[23.0%] left-1/2 w-[76%] h-[33%] z-[20]',
    align: 'object-top'
  };
}

export function getOuterwearTopography(garment) {
  if (!garment) return { classes: 'top-[22.0%] left-1/2 w-[82%] h-[42%] z-[30] drop-shadow-lg', align: 'object-top' };
  const text = `${garment.sub_category || ''} ${garment.item_type || ''} ${garment.name || ''} ${garment.category || ''}`.toLowerCase();

  // 1. Long coats, trench coats, overcoats, dusters, parkas, long cardigans
  if (
    text.includes('overcoat') ||
    text.includes('trench') ||
    text.includes('duster') ||
    text.includes('cardigan') ||
    text.includes('קרדיגן') ||
    text.includes('מעיל ארוך') ||
    text.includes('טרנץ') ||
    text.includes('пальто') ||
    (text.includes('coat') && (text.includes('long') || text.includes('maxi')))
  ) {
    return {
      classes: 'top-[22.0%] left-1/2 w-[84%] h-[68%] z-[30] drop-shadow-lg',
      align: 'object-top'
    };
  }

  // 2. Cropped jackets, shrugs, boleros
  if (
    text.includes('bolero') ||
    text.includes('shrug') ||
    text.includes('עליונית קצרה') ||
    (text.includes('jacket') && text.includes('crop'))
  ) {
    return {
      classes: 'top-[22.0%] left-1/2 w-[80%] h-[28%] z-[30] drop-shadow-lg',
      align: 'object-top'
    };
  }

  // 2.5 Sleeveless vests / gilets / waistcoats
  if (isSleevelessVestText(text)) {
    return {
      classes: 'top-[22.5%] left-1/2 w-[72%] h-[34%] z-[30] drop-shadow-lg',
      align: 'object-top'
    };
  }

  // 3. Standard Jacket / Blazer / Cardigan (Default)
  return {
    classes: 'top-[22.0%] left-1/2 w-[82%] h-[42%] z-[30] drop-shadow-lg',
    align: 'object-top'
  };
}

export function computeEyewearLevelTransform(alpha, width, height) {
  if (!alpha || width < 8 || height < 8) {
    return { shouldRotate: false, angleRad: 0, centerXRatio: 0.5, centerYRatio: 0.5 };
  }
  let count = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      if (alpha[rowOff + x] > 40) {
        sumX += x;
        sumY += y;
        count += 1;
      }
    }
  }
  if (count < 16) {
    return { shouldRotate: false, angleRad: 0, centerXRatio: 0.5, centerYRatio: 0.5 };
  }
  const cx = sumX / count;
  const cy = sumY / count;
  let mu20 = 0;
  let mu02 = 0;
  let mu11 = 0;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    const dy = y - cy;
    for (let x = 0; x < width; x++) {
      if (alpha[rowOff + x] > 40) {
        const dx = x - cx;
        mu20 += dx * dx;
        mu02 += dy * dy;
        mu11 += dx * dy;
      }
    }
  }
  mu20 /= count;
  mu02 /= count;
  mu11 /= count;

  const trace = mu20 + mu02;
  const diff = mu20 - mu02;
  const disc = Math.sqrt(Math.max(0, diff * diff + 4 * mu11 * mu11));
  const lamMax = 0.5 * (trace + disc);
  const lamMin = Math.max(1e-6, 0.5 * (trace - disc));
  const elongation = lamMax / lamMin;
  const angleRad = 0.5 * Math.atan2(2 * mu11, diff);
  const absAngle = Math.abs(angleRad);
  const shouldRotate = elongation >= 1.30 && absAngle >= 0.045 && absAngle <= 0.65;

  return {
    shouldRotate,
    angleRad: shouldRotate ? angleRad : 0,
    centerXRatio: Math.max(0.25, Math.min(0.75, cx / Math.max(1, width - 1))),
    centerYRatio: Math.max(0.25, Math.min(0.75, cy / Math.max(1, height - 1))),
  };
}

// ─── Garment Shoulder Line Detection & Metrics Calculation ───
export function calculateGarmentShoulderLine(alphaArray, w, h) {
  let topY = -1;
  let bottomY = -1;
  for (let y = 0; y < h; y++) {
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      if (alphaArray[rowOffset + x] > 20) {
        if (topY === -1) topY = y;
        bottomY = y;
        break;
      }
    }
  }

  if (topY === -1) {
    return { shoulderYRatio: 0.13, shoulderCenterXRatio: 0.50, shoulderWidthRatio: 0.60 };
  }

  const garmentH = bottomY - topY + 1;
  const maxScanY = Math.min(bottomY, topY + Math.floor(garmentH * 0.42));

  const yIndices = [];
  const lefts = [];
  const rights = [];
  const widths = [];
  const centers = [];

  for (let y = topY; y < maxScanY; y++) {
    let minX = -1;
    let maxX = -1;
    const rowOffset = y * w;
    for (let x = 0; x < w; x++) {
      if (alphaArray[rowOffset + x] > 20) {
        if (minX === -1) minX = x;
        maxX = x;
      }
    }
    if (minX !== -1) {
      yIndices.push(y - topY);
      lefts.push(minX);
      rights.push(maxX);
      widths.push(maxX - minX + 1);
      centers.push((minX + maxX) / 2);
    }
  }

  const n = widths.length;
  if (n < 10) {
    return { shoulderYRatio: 0.13, shoulderCenterXRatio: 0.50, shoulderWidthRatio: 0.60 };
  }

  // Moving average smoothing (kernel size 5)
  const k = Math.max(3, Math.min(9, Math.floor(n / 8) | 1));
  const halfK = Math.floor(k / 2);
  const smoothW = new Float64Array(n);
  const smoothLeft = new Float64Array(n);
  const smoothRight = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    let sumW = 0, sumL = 0, sumR = 0, count = 0;
    for (let j = Math.max(0, i - halfK); j <= Math.min(n - 1, i + halfK); j++) {
      sumW += widths[j];
      sumL += lefts[j];
      sumR += rights[j];
      count++;
    }
    smoothW[i] = sumW / count;
    smoothLeft[i] = sumL / count;
    smoothRight[i] = sumR / count;
  }

  // Check sleeveless peak in upper 25% (shoulder strap tips before armhole cutaways)
  const upper25Len = Math.min(n, Math.floor(garmentH * 0.25));
  let peakIdx = 0;
  let maxW = -1;
  for (let i = 0; i < upper25Len; i++) {
    if (smoothW[i] > maxW) {
      maxW = smoothW[i];
      peakIdx = i;
    }
  }

  let isSleeveless = false;
  if (peakIdx > 5 && peakIdx < upper25Len - 3) {
    if (smoothW[peakIdx] > smoothW[peakIdx + 3] + 2) {
      isSleeveless = true;
    }
  }

  let chosenIdx = peakIdx;
  if (!isSleeveless) {
    // Sleeved: find elbow where rate of left/right expansion flattens into shoulder/arm drop
    const slopeSum = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) {
      const dL = Math.abs(smoothLeft[i + 1] - smoothLeft[i - 1]) / 2;
      const dR = Math.abs(smoothRight[i + 1] - smoothRight[i - 1]) / 2;
      slopeSum[i] = dL + dR;
    }

    const minIdx = Math.max(2, Math.min(Math.floor(garmentH * 0.06), n - 5));
    const maxIdx = Math.max(minIdx + 2, Math.min(Math.floor(garmentH * 0.22), n - 2));

    let minSlope = Infinity;
    for (let i = minIdx; i <= maxIdx; i++) {
      if (slopeSum[i] < minSlope) {
        minSlope = slopeSum[i];
        chosenIdx = i;
      }
    }
  }

  const shoulderY = yIndices[chosenIdx];
  const shoulderW = widths[chosenIdx];
  const shoulderCx = centers[chosenIdx];

  return {
    shoulderY,
    shoulderYRatio: Math.max(0.04, Math.min(0.24, shoulderY / garmentH)),
    shoulderCx,
    shoulderCenterXRatio: Math.max(0.35, Math.min(0.65, shoulderCx / w)),
    shoulderW,
    shoulderWidthRatio: Math.max(0.35, Math.min(0.85, shoulderW / w))
  };
}

// In-memory cache for dynamically trimmed garment data URLs and detected shoulder landmarks
