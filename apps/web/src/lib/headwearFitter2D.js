/**
 * 2D Headwear Classification, Orientation & Anatomical Skull Fitting (`headwearFitter2D.js`)
 *
 * Extracted verbatim as an acyclic leaf module from `closetGarmentFitter.js` (ADR-0044).
 * Re-exported from `closetGarmentFitter.js` so all existing callers keep identical imports.
 */

// ─── 2D Headwear Classification, Orientation & Anatomical Skull Fitting ───

const fittedHeadwear2DCache = new Map();

const RE_HW_HEADBAND = /(?:^|[^\p{L}\p{N}])(?:headbands?|head\s*bands?|sweatbands?|hairbands?|hair\s*bands?|bandeau|stirnband|[הו]?(?:סרט\s*ראש|סרט\s*זיעה|קשת)|عصابة\s*رأس|повязка)(?=$|[^\p{L}\p{N}])|发带|ヘアバンド|헤어밴드/iu;
const RE_HW_BANDANA = /(?:^|[^\p{L}\p{N}])(?:bandanas?|bandannas?|do-?rags?|durags?|kerchiefs?|[הו]?(?:בנדנה|בנדנות)|باندانا|бандана)(?=$|[^\p{L}\p{N}])|头巾|バンダナ|반다나/iu;
const RE_HW_HEADSCARF = /(?:^|[^\p{L}\p{N}])(?:head\s*scarf|headscarf|hair\s*scarf|head\s*wrap|headwrap|turban|hijab|tichel|mitpachat|[הו]?(?:מטפחת|טורבן|טיכל|חיג['’]?אב|כיסוי\s*ראש))(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_KIPPAH = /(?:^|[^\p{L}\p{N}])(?:kippah|yarmulke|kippa|[הו]?כיפה)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BERET = /(?:^|[^\p{L}\p{N}])(?:beret|boina|béret|[הו]?ברט)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_TRAPPER = /(?:^|[^\p{L}\p{N}])(?:trapper|ushanka|aviator\s*hat|bomber\s*hat|trooper\s*hat|earflap|כובע\s*(?:טייס|פרווה|אוזניים)|אושנקה|ушанка)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_LEGIONNAIRE = /(?:^|[^\p{L}\p{N}])(?:legionnaire|sahara|saharienne|neck\s*flap|sun\s*flap|flap\s*cap|neck\s*shield|neck\s*cover|neck\s*protection|back\s*flap|nape\s*flap|kepi|לגיונר|ליגיונר|מגן\s*עורף|כיסוי\s*עורף|כיסוי\s*לעורף|הגנה\s*(?:מלאה\s*)?לעורף|הגנת\s*עורף|מגן\s*צוואר|כיסוי\s*צוואר)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BEANIE = /(?:^|[^\p{L}\p{N}])(?:beanies?|skullcaps?|toques?|tuques?|watch\s*caps?|knit\s*caps?|pom\s*hats?|bobble\s*hats?|כובע\s*צמר|כובע\s*גרב)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_COWBOY = /(?:^|[^\p{L}\p{N}])(?:cowboy|stetson|western\s*hat|ranch\s*hat|outback|cattleman|קאובוי)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_NEWSBOY = /(?:^|[^\p{L}\p{N}])(?:newsboy|baker\s*boy|bakerboy|gatsby|cabbie|8-panel|eight\s*panel|applejack|poorboy|peaky|כובע\s*(?:ניוזבוי|גטסבי)|gavroche|ballonmütze|восьмиклинка|报童帽|八角帽|キャスケット|뉴스보이캡)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_FLAT_CAP = /(?:^|[^\p{L}\p{N}])(?:flat\s*cap|driver\s*cap|driving\s*cap|ivy\s*cap|scally|duckbill|tweed\s*cap|קסקט)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_FASCINATOR = /(?:^|[^\p{L}\p{N}])(?:fascinator|פסינייטור|כובעון\s*ערב|фасинатор)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_PILLBOX = /(?:^|[^\p{L}\p{N}])(?:pillbox|פילבוקס|шляпка[\s-]*таблетка)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_CLOCHE = /(?:^|[^\p{L}\p{N}])(?:cloche|קלוש|клош)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BOATER = /(?:^|[^\p{L}\p{N}])(?:boater|בואטר|канотье)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_SUN_FLOPPY = /(?:^|[^\p{L}\p{N}])(?:sun\s*hat|sunhat|floppy|straw\s*hat|beach\s*hat|wide[\s-]*brim|כובע\s*שמש|כובע\s*קש|שוליים\s*רחבים|соломенная\s*шляпа)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_VISOR = /(?:^|[^\p{L}\p{N}])(?:sun\s*visor|tennis\s*visor|golf\s*visor|open[-\s]?top\s*visor|מצחיית\s*שמש|מצחיית\s*טניס|מצחיית\s*גולף|козырек\s*от\s*солнца|サンバイザー|선바이저)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BUCKET = /(?:^|[^\p{L}\p{N}])(?:bucket\s*hat|bucket|כובע\s*דלי|כובע\s*טמבל|панама|バケットハット|버킷햇|渔夫帽)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BRIMMED = /(?:^|[^\p{L}\p{N}])(?:fedoras?|trilby|panama|bowler|derby|sombrero|פדורה|מגבעת)(?=$|[^\p{L}\p{N}])/iu;
const RE_HW_BASEBALL_CAP = /(?:^|[^\p{L}\p{N}])(?:baseball|snapback|trucker|dad\s*hat|strapback|fitted\s*cap|sports?\s*cap|tennis\s*cap|running\s*cap|golf\s*cap|caps?|כובע\s*מצחייה)(?=$|[^\p{L}\p{N}])/iu;

const HEADWEAR_SPEC = {
  baseball_cap: { wFactor: 1.14, wMin: 1.04, wMax: 1.32, topFrac: -0.21, topMin: -0.34, topMax: -0.12, maxBotFrac: 0.365, targetCrownFrac: 0.42 },
  flat_cap:     { wFactor: 1.10, wMin: 1.02, wMax: 1.28, topFrac: -0.17, topMin: -0.28, topMax: -0.09, maxBotFrac: 0.35,  targetCrownFrac: 0.38 },
  newsboy:      { wFactor: 1.14, wMin: 1.06, wMax: 1.34, topFrac: -0.20, topMin: -0.34, topMax: -0.11, maxBotFrac: 0.36,  targetCrownFrac: 0.42 },
  beanie:       { wFactor: 1.08, wMin: 0.96, wMax: 1.22, topFrac: -0.22, topMin: -0.44, topMax: -0.12, maxBotFrac: 0.28,  targetCrownFrac: 0.46 },
  kippah:       { wFactor: 0.66, wMin: 0.58, wMax: 0.78, topFrac: -0.12, topMin: -0.22, topMax: -0.05, maxBotFrac: 0.10,  targetCrownFrac: 0.22 },
  beret:        { wFactor: 1.24, wMin: 1.10, wMax: 1.48, topFrac: -0.20, topMin: -0.34, topMax: -0.10, maxBotFrac: 0.25,  targetCrownFrac: 0.42 },
  fedora:       { wFactor: 1.54, wMin: 1.26, wMax: 2.08, topFrac: -0.23, topMin: -0.46, topMax: -0.12, maxBotFrac: 0.31,  targetCrownFrac: 0.46 },
  cowboy:       { wFactor: 1.66, wMin: 1.40, wMax: 2.15, topFrac: -0.27, topMin: -0.48, topMax: -0.15, maxBotFrac: 0.31,  targetCrownFrac: 0.50 },
  headscarf:    { wFactor: 1.26, wMin: 1.10, wMax: 1.50, topFrac: -0.14, topMin: -0.28, topMax: -0.06, maxBotFrac: 0.62,  targetCrownFrac: 0.72 },
  bandana:      { wFactor: 1.08, wMin: 0.98, wMax: 1.24, topFrac: -0.10, topMin: -0.22, topMax: -0.04, maxBotFrac: 0.30,  targetCrownFrac: 0.40 },
  headband:     { wFactor: 1.05, wMin: 0.96, wMax: 1.16, topFrac: 0.06,  topMin: -0.02, topMax: 0.12,  maxBotFrac: 0.28,  targetCrownFrac: 0.22 },
  trapper:      { wFactor: 1.24, wMin: 1.12, wMax: 1.42, topFrac: -0.20, topMin: -0.36, topMax: -0.10, maxBotFrac: 1.05,  targetCrownFrac: 0.44 },
  legionnaire:  { wFactor: 1.20, wMin: 1.10, wMax: 1.62, topFrac: -0.20, topMin: -0.36, topMax: -0.10, maxBotFrac: 1.15,  targetCrownFrac: 0.42 },
  fascinator:   { wFactor: 0.78, wMin: 0.62, wMax: 1.05, topFrac: -0.26, topMin: -0.44, topMax: -0.12, maxBotFrac: 0.14,  targetCrownFrac: 0.34 },
  pillbox:      { wFactor: 0.92, wMin: 0.78, wMax: 1.12, topFrac: -0.24, topMin: -0.38, topMax: -0.12, maxBotFrac: 0.16,  targetCrownFrac: 0.34 },
  cloche:       { wFactor: 1.18, wMin: 1.06, wMax: 1.38, topFrac: -0.20, topMin: -0.34, topMax: -0.10, maxBotFrac: 0.34,  targetCrownFrac: 0.48 },
  sun_hat:      { wFactor: 1.92, wMin: 1.56, wMax: 2.45, topFrac: -0.24, topMin: -0.46, topMax: -0.12, maxBotFrac: 0.32,  targetCrownFrac: 0.48 },
  boater:       { wFactor: 1.62, wMin: 1.36, wMax: 2.05, topFrac: -0.22, topMin: -0.40, topMax: -0.10, maxBotFrac: 0.28,  targetCrownFrac: 0.42 },
  visor:        { wFactor: 1.24, wMin: 1.08, wMax: 1.48, topFrac: 0.02,  topMin: -0.06, topMax: 0.10,  maxBotFrac: 0.34,  targetCrownFrac: 0.28 },
  bucket:       { wFactor: 1.38, wMin: 1.20, wMax: 1.68, topFrac: -0.21, topMin: -0.36, topMax: -0.10, maxBotFrac: 0.33,  targetCrownFrac: 0.44 },
};

const BASELINE_BRIM_RATIO = {
  fedora: 1.48,
  cowboy: 1.58,
  legionnaire: 1.22,
  fascinator: 1.05,
  pillbox: 1.00,
  cloche: 1.24,
  sun_hat: 1.95,
  boater: 1.65,
  visor: 1.18,
  bucket: 1.42,
  beret: 1.18,
  baseball_cap: 1.08,
  flat_cap: 1.06,
  newsboy: 1.08,
  beanie: 1.02,
  kippah: 1.00,
  headscarf: 1.15,
  bandana: 1.05,
  headband: 1.00,
  trapper: 1.12,
};

function clampHW(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function defaultHeadwearFallbackAnatomy() {
  return {
    isMale: false,
    viewBoxHeight: 450,
    yHeadTop: 52,
    yChin: 99,
    X0: 100,
  };
}

/**
 * Classifies a headwear catalog item into its anatomical 2D fitting style.
 * @param {object|string} garment
 * @returns {string}
 */
export function classifyHeadwear2D(garment = {}) {
  const idText = typeof garment === 'string'
    ? garment
    : `${garment?.sub_category || ''} ${garment?.item_type || ''} ${garment?.title || ''} ${garment?.name || ''}`.toLowerCase();
  const fullText = typeof garment === 'string'
    ? garment
    : `${idText} ${garment?.caption || ''}`.toLowerCase();
  const matchSpecific = (t) => {
    if (RE_HW_HEADBAND.test(t)) return 'headband';
    if (RE_HW_BANDANA.test(t)) return 'bandana';
    if (RE_HW_HEADSCARF.test(t)) return 'headscarf';
    if (RE_HW_KIPPAH.test(t)) return 'kippah';
    if (RE_HW_BERET.test(t)) return 'beret';
    if (RE_HW_TRAPPER.test(t)) return 'trapper';
    if (RE_HW_LEGIONNAIRE.test(t)) return 'legionnaire';
    if (RE_HW_BEANIE.test(t)) return 'beanie';
    if (RE_HW_COWBOY.test(t)) return 'cowboy';
    if (RE_HW_NEWSBOY.test(t)) return 'newsboy';
    if (RE_HW_FLAT_CAP.test(t)) return 'flat_cap';
    if (RE_HW_FASCINATOR.test(t)) return 'fascinator';
    if (RE_HW_PILLBOX.test(t)) return 'pillbox';
    if (RE_HW_CLOCHE.test(t)) return 'cloche';
    if (RE_HW_BOATER.test(t)) return 'boater';
    if (RE_HW_SUN_FLOPPY.test(t)) return 'sun_hat';
    if (RE_HW_VISOR.test(t)) return 'visor';
    if (RE_HW_BUCKET.test(t)) return 'bucket';
    if (RE_HW_BRIMMED.test(t)) return 'fedora';
    return null;
  };
  const idMatch = matchSpecific(idText);
  if ((!idMatch || idMatch === 'fedora' || idMatch === 'baseball_cap') && RE_HW_LEGIONNAIRE.test(fullText)) {
    return 'legionnaire';
  }
  return idMatch || (RE_HW_BASEBALL_CAP.test(idText) ? 'baseball_cap' : null) || matchSpecific(fullText) || (RE_HW_BASEBALL_CAP.test(fullText) ? 'baseball_cap' : 'baseball_cap');
}

function scanAlphaSpans(alpha, w, h, threshold = 45) {
  const left = new Int32Array(h).fill(-1);
  const right = new Int32Array(h).fill(-1);
  const width = new Float32Array(h);
  const midX = new Float32Array(h);
  const rowOpaque = new Int32Array(h);
  let opaqueCount = 0;
  let maxW = 0;
  let maxRowOpaque = 0;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let l = -1;
    let r = -1;
    let rCount = 0;
    for (let x = 0; x < w; x++) {
      if (alpha[rowOff + x] > threshold) {
        opaqueCount++;
        rCount++;
        if (l < 0) l = x;
        r = x;
      }
    }
    rowOpaque[y] = rCount;
    if (rCount > maxRowOpaque) maxRowOpaque = rCount;
    if (l >= 0) {
      left[y] = l;
      right[y] = r;
      const rw = r - l + 1;
      width[y] = rw;
      midX[y] = 0.5 * (l + r);
      if (rw > maxW) maxW = rw;
    }
  }
  return { left, right, width, midX, rowOpaque, opaqueCount, maxW, maxRowOpaque };
}

/**
 * Analyzes a cropped headwear alpha mask to detect:
 *  - whether it is a clean cutout (`isSegmented`) vs opaque rectangle
 *  - unintentional in-plane tilt (`rollDeg`) to straighten upright hats
 *  - crown-to-visor seam (`ySeam`, `hasDownwardVisor`) when overhead flat-lay caps
 *    point their bill downward across what would become the avatar's eyes/face.
 */
export function analyzeHeadwearContour(alpha, w, h, kind = 'baseball_cap') {
  const spec = HEADWEAR_SPEC[kind] || HEADWEAR_SPEC.baseball_cap;
  const fallbackCrownHWRatio = spec.targetCrownFrac / (spec.wFactor * 0.70);
  if (!alpha || w < 8 || h < 8) {
    return {
      isSegmented: false,
      rollDeg: 0,
      hasDownwardVisor: false,
      ySeam: h,
      seamRatio: 1,
      isSideProfile: w > h * 1.28,
      maxW: w,
      brimToCrownRatio: BASELINE_BRIM_RATIO[kind] || 1.0,
      crownHeightToWidthRatio: fallbackCrownHWRatio,
    };
  }

  const spans = scanAlphaSpans(alpha, w, h, 45);
  const fillRatio = spans.opaqueCount / Math.max(1, w * h);
  const isSegmented = fillRatio < 0.92;
  const maxW = Math.max(1, spans.maxW);
  const isSideProfile = w > h * 1.28;

  // Estimate unintentional roll tilt from vertical centerlines of upper/mid crown
  let rollDeg = 0;
  if (isSegmented && !isSideProfile && kind !== 'beret' && kind !== 'headscarf' && kind !== 'bandana' && kind !== 'headband') {
    const y0 = Math.floor(h * 0.16);
    const y1 = Math.floor(h * 0.58);
    let sw = 0;
    let sy = 0;
    let sx = 0;
    let syy = 0;
    let syx = 0;
    let count = 0;
    for (let y = y0; y <= y1; y++) {
      if (spans.width[y] >= maxW * 0.42) {
        const wt = spans.width[y];
        const mx = spans.midX[y];
        sw += wt;
        sy += wt * y;
        sx += wt * mx;
        syy += wt * y * y;
        syx += wt * y * mx;
        count++;
      }
    }
    if (count >= 6 && sw > 0) {
      const meanY = sy / sw;
      const meanX = sx / sw;
      const denom = syy - sw * meanY * meanY;
      if (denom > 1e-3) {
        const slopeDxDy = (syx - sw * meanY * meanX) / denom;
        const deg = (Math.atan(slopeDxDy) * 180) / Math.PI;
        // Only straighten meaningful tilted photos and avoid over-rotating asymmetric brims
        if (Math.abs(deg) >= 3.5 && Math.abs(deg) <= 36) {
          rollDeg = deg;
        }
      }
    }
  }

  // Detect overhead flat-lay caps whose curved visor points downward (`ySeam..h-1`)
  let hasDownwardVisor = false;
  let ySeam = h - 1;
  if (
    isSegmented &&
    !isSideProfile &&
    (kind === 'baseball_cap' || kind === 'flat_cap') &&
    h / maxW >= 0.78
  ) {
    const searchStart = Math.max(2, Math.floor(h * 0.34));
    const searchEnd = Math.min(h - 3, Math.floor(h * 0.68));
    // Crown widens to temple band around yMax; lower brow seam is the lowest row staying broad
    // right before the bill begins narrowing cleanly toward the rounded visor tip.
    let crownPeakY = searchStart;
    let crownPeakW = 0;
    for (let y = searchStart; y <= searchEnd; y++) {
      if (spans.width[y] > crownPeakW) {
        crownPeakW = spans.width[y];
        crownPeakY = y;
      }
    }
    let seamCand = crownPeakY;
    const minSeamW = crownPeakW * 0.93;
    for (let y = crownPeakY; y <= searchEnd; y++) {
      if (spans.width[y] >= minSeamW) {
        seamCand = y;
      }
    }
    // Refine to local notch or inflection if one exists shortly after crownPeakY
    let bestDropSeam = seamCand;
    for (let y = Math.max(Math.floor(h * 0.42), crownPeakY); y <= searchEnd; y++) {
      const lookAhead = Math.min(h - 1, y + Math.max(3, Math.round(h * 0.08)));
      if (spans.width[y] >= crownPeakW * 0.88 && spans.width[lookAhead] < spans.width[y] * 0.90) {
        bestDropSeam = y;
        break;
      }
    }
    const candidateY = Math.max(Math.floor(h * 0.44), Math.min(Math.floor(h * 0.66), bestDropSeam));
    const visorFrac = (h - 1 - candidateY) / Math.max(1, h);
    const wVisorMid = spans.width[Math.min(h - 1, Math.round(candidateY + (h - 1 - candidateY) * 0.55))];
    const wVisorTip = spans.width[Math.min(h - 1, Math.round(candidateY + (h - 1 - candidateY) * 0.85))];
    if (visorFrac >= 0.24 && (wVisorMid < maxW * 0.92 || wVisorTip < maxW * 0.72 || h / maxW >= 0.88)) {
      hasDownwardVisor = true;
      ySeam = candidateY;
    }
  }

  // Detect the solid knit crown band for beanies so tall top pom-poms or hanging
  // earflap cords/tassels below the cuff do not shrink the crown tiny on the avatar's head.
  let crownTopFrac = 0;
  let crownBotFrac = 1;
  let crownWidthFrac = 1;
  if (isSegmented && kind === 'beanie' && spans.maxRowOpaque > 0) {
    let peakY = 0;
    for (let y = 0; y < h; y++) {
      if (spans.rowOpaque[y] === spans.maxRowOpaque) {
        peakY = y;
        break;
      }
    }
    const denseThresh = spans.maxRowOpaque * 0.50;
    let cTop = peakY;
    let gap = 0;
    for (let y = peakY - 1; y >= 0; y--) {
      if (spans.rowOpaque[y] >= denseThresh) {
        cTop = y;
        gap = 0;
      } else {
        gap++;
        if (gap > Math.max(2, Math.round(h * 0.03))) break;
      }
    }
    let cBot = peakY;
    gap = 0;
    for (let y = peakY + 1; y < h; y++) {
      if (spans.rowOpaque[y] >= denseThresh) {
        cBot = y;
        gap = 0;
      } else {
        gap++;
        if (gap > Math.max(2, Math.round(h * 0.03))) break;
      }
    }
    let crownW = 0;
    for (let y = cTop; y <= cBot; y++) {
      if (spans.width[y] > crownW) crownW = spans.width[y];
    }
    if (crownW > 0 && cBot > cTop) {
      crownTopFrac = cTop / Math.max(1, h);
      crownBotFrac = (cBot + 1) / Math.max(1, h);
      crownWidthFrac = Math.max(0.55, Math.min(1, crownW / Math.max(1, w)));
    }
  }

  // Measure brim-to-crown width ratio & crown height-to-width ratio from alpha spans
  // so 2D fitting scales wide-brim sun hats wide, slim beanies snug, and tall crowns tall.
  let brimToCrownRatio = BASELINE_BRIM_RATIO[kind] || 1.0;
  let crownHeightToWidthRatio = fallbackCrownHWRatio;
  if (isSegmented) {
    let yFirst = 0;
    while (yFirst < h && spans.width[yFirst] <= 0) yFirst++;
    let yLast = h - 1;
    while (yLast > yFirst && spans.width[yLast] <= 0) yLast--;
    const occH = Math.max(1, yLast - yFirst + 1);

    const upperWidths = [];
    const uStart = yFirst + Math.floor(occH * 0.16);
    const uEnd = Math.min(yLast, yFirst + Math.floor(occH * 0.48));
    for (let y = uStart; y <= uEnd; y++) {
      if (spans.width[y] > 0) upperWidths.push(spans.width[y]);
    }
    upperWidths.sort((a, b) => a - b);
    const crownMidW = upperWidths.length > 0
      ? upperWidths[Math.floor(upperWidths.length * 0.5)]
      : maxW;

    const lowerWidths = [];
    const lStart = yFirst + Math.floor(occH * 0.52);
    let brimPeakY = lStart;
    let brimPeakW = 0;
    for (let y = lStart; y <= yLast; y++) {
      if (spans.width[y] > 0) {
        lowerWidths.push(spans.width[y]);
        if (spans.width[y] > brimPeakW) {
          brimPeakW = spans.width[y];
          brimPeakY = y;
        }
      }
    }
    lowerWidths.sort((a, b) => a - b);
    const brimW = lowerWidths.length > 0
      ? lowerWidths[Math.min(lowerWidths.length - 1, Math.floor(lowerWidths.length * 0.92))]
      : maxW;

    if (crownMidW > 0) {
      brimToCrownRatio = clampHW(brimW / crownMidW, 0.78, 3.20);
    }

    let effCrownH = occH;
    let effCrownW = Math.max(1, crownMidW);
    if (kind === 'beanie' && crownBotFrac > crownTopFrac && crownWidthFrac > 0) {
      effCrownH = Math.max(1, (crownBotFrac - crownTopFrac) * h);
      effCrownW = Math.max(1, crownWidthFrac * w);
    } else if (brimToCrownRatio > 1.24 && brimPeakY > yFirst + occH * 0.36) {
      let crownBaseY = Math.min(brimPeakY, yFirst + Math.floor(occH * 0.58));
      for (let y = yFirst + Math.floor(occH * 0.34); y < brimPeakY; y++) {
        if (spans.width[y] > 0 && spans.width[y] <= crownMidW * 1.18) {
          crownBaseY = y;
        } else if (spans.width[y] > crownMidW * 1.22) {
          break;
        }
      }
      effCrownH = Math.max(occH * 0.34, crownBaseY - yFirst + 1);
    }
    crownHeightToWidthRatio = clampHW(effCrownH / effCrownW, 0.20, 2.20);
  } else {
    crownHeightToWidthRatio = clampHW(h / Math.max(1, w), 0.24, 1.90);
  }

  return {
    isSegmented,
    rollDeg,
    hasDownwardVisor,
    ySeam,
    seamRatio: ySeam / Math.max(1, h),
    isSideProfile,
    maxW,
    fillRatio,
    crownTopFrac,
    crownBotFrac,
    crownWidthFrac,
    brimToCrownRatio: Number(brimToCrownRatio.toFixed(3)),
    crownHeightToWidthRatio: Number(crownHeightToWidthRatio.toFixed(3)),
  };
}

function stripWhiteBorderBackdropIfOpaque(data, w, h) {
  const n = w * h;
  if (n < 64) return false;
  let borderCount = 0;
  let whiteBorderCount = 0;
  let transparentCount = 0;
  const isNeutralWhite = (p) => (
    data[p + 3] > 220 &&
    data[p] >= 234 &&
    data[p + 1] >= 234 &&
    data[p + 2] >= 234 &&
    Math.max(data[p], data[p + 1], data[p + 2]) - Math.min(data[p], data[p + 1], data[p + 2]) <= 18
  );
  for (let x = 0; x < w; x++) {
    for (const y of [0, h - 1]) {
      borderCount++;
      const p = (y * w + x) * 4;
      if (data[p + 3] < 40) transparentCount++;
      else if (isNeutralWhite(p)) whiteBorderCount++;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    for (const x of [0, w - 1]) {
      borderCount++;
      const p = (y * w + x) * 4;
      if (data[p + 3] < 40) transparentCount++;
      else if (isNeutralWhite(p)) whiteBorderCount++;
    }
  }
  // Only run on non-transparent product photos resting on a bright neutral white backdrop
  if (transparentCount > borderCount * 0.10 || whiteBorderCount < borderCount * 0.80) {
    return false;
  }

  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const tryPush = (idx) => {
    if (visited[idx]) return;
    if (!isNeutralWhite(idx * 4)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };
  for (let x = 0; x < w; x++) {
    tryPush(x);
    tryPush((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    tryPush(y * w);
    tryPush(y * w + (w - 1));
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) tryPush(idx - 1);
    if (x + 1 < w) tryPush(idx + 1);
    if (y > 0) tryPush(idx - w);
    if (y + 1 < h) tryPush(idx + w);
  }
  const removedFrac = tail / n;
  if (removedFrac < 0.08 || removedFrac > 0.88) return false;
  for (let i = 0; i < tail; i++) {
    data[queue[i] * 4 + 3] = 0;
  }
  return true;
}

function cropRgbaTight(srcCanvas, alphaThreshold = 35) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let fringeModified = stripWhiteBorderBackdropIfOpaque(data, w, h);

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const p = (rowOff + x) * 4;
      let a = data[p + 3];
      if (a > 0 && a < 90 && data[p] > 218 && data[p + 1] > 218 && data[p + 2] > 218) {
        a = 0;
        data[p + 3] = 0;
        fringeModified = true;
      }
      if (a > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (fringeModified) {
    ctx.putImageData(imgData, 0, 0);
  }
  if (maxX < minX || maxY < minY) return null;

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cropCtx) return null;
  cropCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
  const cropData = cropCtx.getImageData(0, 0, cropW, cropH).data;
  const alpha = new Uint8ClampedArray(cropW * cropH);
  for (let i = 0; i < cropW * cropH; i++) {
    alpha[i] = cropData[i * 4 + 3];
  }
  return { canvas: cropCanvas, alpha, w: cropW, h: cropH };
}

function rotateCanvasUpright(cropCanvas, rollDeg) {
  const cw = cropCanvas.width;
  const ch = cropCanvas.height;
  const rad = (-rollDeg * Math.PI) / 180;
  const diag = Math.ceil(Math.hypot(cw, ch)) + 4;
  const rotCanvas = document.createElement('canvas');
  rotCanvas.width = diag;
  rotCanvas.height = diag;
  const rctx = rotCanvas.getContext('2d', { willReadFrequently: true });
  if (!rctx) return null;
  rctx.save();
  rctx.translate(diag * 0.5, diag * 0.5);
  rctx.rotate(rad);
  rctx.drawImage(cropCanvas, -cw * 0.5, -ch * 0.5);
  rctx.restore();
  return cropRgbaTight(rotCanvas, 35);
}

/**
 * Re-projects an overhead/flat-lay baseball or flat cap onto a front-worn perspective:
 * - Crown rows (`0..ySeam`) stay crisp and upright (preserving logos and embroidery)
 *   with a slight natural temple perspective pinch near the brow edge.
 * - Downward-pointing visor (`ySeam..h-1`) is pitch-foreshortened into an arched
 *   front brow brim (~24% of crown height) with subtle under-bill depth contrast.
 */
function renderFrontPitchedCapCanvas(cropCanvas, alpha, w, h, ySeam) {
  const crownH = Math.max(12, ySeam);
  const visorSrcH = Math.max(4, h - 1 - ySeam);
  const outW = Math.max(32, w);
  // Overhead flat-lay caps show deeper back-to-front crown depth; pitch upper dome gently to front view
  const crownOutH = Math.min(crownH, Math.max(14, Math.round(outW * 0.58)));
  const visorOutH = Math.max(7, Math.round(crownOutH * 0.21));
  const outH = crownOutH + visorOutH;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const octx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!octx) return cropCanvas;

  // 1. Project upright crown (`0..ySeam`) onto front view with arched brow contour
  //    Compress upper/rear dome slightly more than lower front logo panel so emblems stay crisp
  const crownCurveLift = Math.max(1.5, crownOutH * 0.045);
  const colSlices = Math.min(48, Math.max(16, Math.round(outW / 3)));
  const sliceW = outW / colSlices;
  const splitSrcY = Math.round(crownH * 0.42);
  const splitOutY = Math.round(crownOutH * 0.36);

  for (let c = 0; c < colSlices; c++) {
    const sx0 = (c / colSlices) * outW;
    const sw = Math.max(1, sliceW + 0.6);
    const u = (c + 0.5) / colSlices; // 0..1 left..right
    const archOffset = Math.sin(u * Math.PI) * crownCurveLift; // brow center curves gently upward in front view

    // Upper dome band (soft pitch foreshortening)
    octx.drawImage(
      cropCanvas,
      sx0, 0, sw, splitSrcY,
      sx0, 0, sw, splitOutY
    );
    // Lower front emblem panel (preserved upright above brow arch)
    octx.drawImage(
      cropCanvas,
      sx0, splitSrcY, sw, Math.max(2, crownH - splitSrcY),
      sx0, splitOutY, sw, Math.max(2, crownOutH - splitOutY - archOffset)
    );

    // 2. Foreshortened arched front visor strip (`ySeam..h-1` compressed & arched over brow)
    const syV0 = ySeam;
    const dyV0 = Math.max(1, crownOutH - archOffset - 1);
    const edgeDrop = (1 - Math.sin(u * Math.PI)) * (visorOutH * 0.24);
    const stripVisorH = Math.max(3, visorOutH * (1 - 0.15 * Math.pow(Math.abs(u - 0.5) * 2, 2)));
    octx.drawImage(
      cropCanvas,
      sx0, syV0, sw, visorSrcH,
      sx0, dyV0 + edgeDrop * 0.25, sw, stripVisorH
    );
  }

  // Subtle under-bill cast gradient along compressed visor so it reads as projecting forward
  const grad = octx.createLinearGradient(0, Math.max(0, crownOutH - crownCurveLift), 0, outH);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.12)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.04)');
  octx.save();
  octx.globalCompositeOperation = 'source-atop';
  octx.fillStyle = grad;
  octx.fillRect(0, Math.max(0, crownOutH - crownCurveLift - 1), outW, outH - Math.max(0, crownOutH - crownCurveLift - 1));
  octx.restore();

  // Final tight crop to eliminate any leftover transparent rim around arched visor
  return cropRgbaTight(outCanvas, 20)?.canvas || outCanvas;
}

/**
 * Re-projects a triangular or square flat-lay bandana / folded headband onto a crisp
 * front-view 2D crown skull dome (or curved forehead strip for `headband`) using
 * strictly opaque interior pixels so corner cutouts never leak white edges.
 */
function renderCrownBandanaCanvas(cropCanvas, alpha, w, h, kind) {
  if (!cropCanvas || !alpha || w < 10 || h < 10) return cropCanvas;
  const spans = scanAlphaSpans(alpha, w, h, 45);
  const maxW = Math.max(1, spans.maxW);
  const fillRatio = spans.opaqueCount / Math.max(1, w * h);

  let topSum = 0;
  let topCnt = 0;
  let botSum = 0;
  let botCnt = 0;
  for (let y = 0; y < Math.max(1, Math.floor(h * 0.30)); y++) {
    if (spans.width[y] > 0) { topSum += spans.width[y]; topCnt++; }
  }
  for (let y = Math.floor(h * 0.65); y < h; y++) {
    if (spans.width[y] > 0) { botSum += spans.width[y]; botCnt++; }
  }
  const wTop = topCnt > 0 ? topSum / topCnt : maxW;
  const wBot = botCnt > 0 ? botSum / botCnt : 0;

  if (kind === 'bandana') {
    const isFlatTriangle = wTop > wBot * 1.15 || wBot < maxW * 0.58 || fillRatio < 0.72;
    if (!isFlatTriangle) return cropCanvas;

    const srcCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return cropCanvas;
    const srcImg = srcCtx.getImageData(0, 0, w, h).data;

    const outW = Math.min(320, Math.max(160, w));
    const outH = Math.round(outW * 0.54);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const octx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!octx) return cropCanvas;

    const outImg = octx.createImageData(outW, outH);
    const out = outImg.data;
    const validRows = [];
    for (let y = 0; y < h; y++) {
      if (spans.width[y] >= maxW * 0.28) validRows.push(y);
    }
    const ySrcStart = validRows.length > 0 ? validRows[0] : 0;
    const ySrcEnd = validRows.length > 0 ? validRows[validRows.length - 1] : h - 1;
    const ySpan = Math.max(1, ySrcEnd - ySrcStart);

    for (let ox = 0; ox < outW; ox++) {
      const u = (ox + 0.5) / outW; // 0..1 left..right temple
      const xc = (u - 0.5) * 2; // -1..1
      const yTopCurve = outH * (0.04 + 0.34 * Math.pow(Math.abs(xc), 1.85));
      const yBotCurve = outH * (0.94 + 0.05 * (1 - Math.sin(u * Math.PI)));
      const bandH = Math.max(2, yBotCurve - yTopCurve);
      // Slight temple cylinder darkening + folded brow crease around ~72% height
      const cylShade = 1.0 - 0.18 * Math.pow(Math.abs(xc), 1.7);

      for (let oy = Math.floor(yTopCurve); oy <= Math.min(outH - 1, Math.ceil(yBotCurve)); oy++) {
        if (oy < 0 || oy >= outH) continue;
        const vNorm = Math.max(0, Math.min(1, (oy - yTopCurve) / bandH));
        // Soft edge AA at top dome and bottom brow hem
        const dEdge = Math.min(oy - yTopCurve, yBotCurve - oy);
        const edgeAlpha = dEdge < 1.3 ? Math.max(0, Math.min(1, dEdge / 1.3)) : 1;

        // Map upper dome from widest opaque core (`0..0.72` of height), avoiding tip narrowing at bottom
        const syFloat = ySrcStart + vNorm * ySpan * 0.72;
        const sy = Math.max(0, Math.min(h - 1, Math.round(syFloat)));
        const rowL = spans.left[sy] >= 0 ? spans.left[sy] : 0;
        const rowR = spans.right[sy] >= 0 ? spans.right[sy] : w - 1;
        const rowW = Math.max(1, rowR - rowL + 1);
        const inset = Math.max(1, rowW * 0.045);
        const sx = Math.max(0, Math.min(w - 1, Math.round(rowL + inset + u * Math.max(1, rowW - 2 * inset))));
        const sp = (sy * w + sx) * 4;
        const dp = (oy * outW + ox) * 4;

        const creaseShade = 1.0 - 0.12 * Math.exp(-Math.pow((vNorm - 0.72) / 0.06, 2));
        const shade = cylShade * creaseShade;
        out[dp] = Math.round(srcImg[sp] * shade);
        out[dp + 1] = Math.round(srcImg[sp + 1] * shade);
        out[dp + 2] = Math.round(srcImg[sp + 2] * shade);
        out[dp + 3] = Math.round(Math.min(255, Math.max(180, srcImg[sp + 3])) * edgeAlpha);
      }
    }
    octx.putImageData(outImg, 0, 0);
    return cropRgbaTight(outCanvas, 20)?.canvas || outCanvas;
  }

  if (kind === 'headband' && h / w > 0.42) {
    const srcCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    if (!srcCtx) return cropCanvas;
    const srcImg = srcCtx.getImageData(0, 0, w, h).data;

    const outW = Math.min(320, Math.max(160, w));
    const outH = Math.round(outW * 0.28);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const octx = outCanvas.getContext('2d', { willReadFrequently: true });
    if (!octx) return cropCanvas;

    const outImg = octx.createImageData(outW, outH);
    const out = outImg.data;
    const midYStart = Math.floor(h * 0.12);
    const midYEnd = Math.min(h - 1, Math.ceil(h * 0.48));
    const midYSpan = Math.max(1, midYEnd - midYStart);

    for (let ox = 0; ox < outW; ox++) {
      const u = (ox + 0.5) / outW;
      const xc = (u - 0.5) * 2;
      const bowY = outH * (0.14 * (1 - Math.sin(u * Math.PI)));
      const yTopCurve = Math.max(0, bowY + 1);
      const yBotCurve = Math.min(outH - 1, yTopCurve + outH * 0.76);
      const bandH = Math.max(2, yBotCurve - yTopCurve);
      const cylShade = 1.0 - 0.16 * Math.pow(Math.abs(xc), 1.6);

      for (let oy = Math.floor(yTopCurve); oy <= Math.ceil(yBotCurve); oy++) {
        if (oy < 0 || oy >= outH) continue;
        const vNorm = Math.max(0, Math.min(1, (oy - yTopCurve) / bandH));
        const dEdge = Math.min(oy - yTopCurve, yBotCurve - oy);
        const edgeAlpha = dEdge < 1.2 ? Math.max(0, Math.min(1, dEdge / 1.2)) : 1;

        const sy = Math.max(0, Math.min(h - 1, Math.round(midYStart + vNorm * midYSpan)));
        const rowL = spans.left[sy] >= 0 ? spans.left[sy] : 0;
        const rowR = spans.right[sy] >= 0 ? spans.right[sy] : w - 1;
        const rowW = Math.max(1, rowR - rowL + 1);
        const inset = Math.max(1, rowW * 0.045);
        const sx = Math.max(0, Math.min(w - 1, Math.round(rowL + inset + u * Math.max(1, rowW - 2 * inset))));
        const sp = (sy * w + sx) * 4;
        const dp = (oy * outW + ox) * 4;

        const pleatShade = 1.0 - 0.07 * Math.abs(Math.sin(vNorm * Math.PI * 2.5));
        const shade = cylShade * pleatShade;
        out[dp] = Math.round(srcImg[sp] * shade);
        out[dp + 1] = Math.round(srcImg[sp + 1] * shade);
        out[dp + 2] = Math.round(srcImg[sp + 2] * shade);
        out[dp + 3] = Math.round(Math.min(255, Math.max(180, srcImg[sp + 3])) * edgeAlpha);
      }
    }
    octx.putImageData(outImg, 0, 0);
    return cropRgbaTight(outCanvas, 20)?.canvas || outCanvas;
  }

  return cropCanvas;
}

/**
 * Fits any 2D headwear item onto `liveAnatomy` (`200 x 450` SVG space):
 *  - Proportional skull sizing (~18.8% for baseball caps vs old 32-34% oversize)
 *  - Upright leveling for tilted hat photos
 *  - Front-view visor pitch foreshortening for overhead flat-lay caps so
 *    eyebrows, eyes, nose, and face stay strictly uncovered.
 */
export function fitHeadwearForAvatar2D(garment, loadedImg = null, liveAnatomy = null, options = {}) {
  const anatomy = liveAnatomy || defaultHeadwearFallbackAnatomy();
  const W = 200;
  const H = anatomy.viewBoxHeight || 450;
  const isMale = Boolean(anatomy.isMale);
  let kind = classifyHeadwear2D(garment);
  const bandanaStyle = options?.bandanaStyle;
  if ((kind === 'bandana' || kind === 'headband') && (bandanaStyle === 'folded' || bandanaStyle === 'full')) {
    kind = bandanaStyle === 'folded' ? 'headband' : 'bandana';
  }
  const spec = HEADWEAR_SPEC[kind] || HEADWEAR_SPEC.baseball_cap;

  const yHeadTop = Number.isFinite(anatomy.yHeadTop) ? anatomy.yHeadTop : 52;
  const yChin = Number.isFinite(anatomy.yChin) ? anatomy.yChin : (yHeadTop + 47);
  const headH = Math.max(24, yChin - yHeadTop);
  const headW = Number.isFinite(anatomy.headW) && anatomy.headW > 10
    ? anatomy.headW
    : headH * (isMale ? 0.695 : 0.675);
  const templeW = headW;
  const cx = typeof anatomy.centerXAtY === 'function'
    ? anatomy.centerXAtY(yHeadTop + headH * 0.25)
    : (anatomy.X0 || 100);

  const imgW = loadedImg ? (loadedImg.naturalWidth || loadedImg.width || 0) : 0;
  const imgH = loadedImg ? (loadedImg.naturalHeight || loadedImg.height || 0) : 0;
  const srcUrl = garment?.clean_image_url || garment?.image_url || garment?.imageUrl || garment?.url || '';
  const loadedImgSrc = loadedImg ? String(loadedImg.currentSrc || loadedImg.src || '') : '';
  const cacheKey = `v5::${srcUrl}::${loadedImgSrc}::${isMale ? 'M' : 'F'}::${kind}::${bandanaStyle || ''}::${yHeadTop.toFixed(1)}::${yChin.toFixed(1)}::${headW.toFixed(1)}::${cx.toFixed(1)}::${imgW}x${imgH}`;
  if (fittedHeadwear2DCache.has(cacheKey)) {
    return fittedHeadwear2DCache.get(cacheKey);
  }

  let canvas = null;
  let rollDeg = 0;
  let foreshortenedVisor = false;
  let seamRatio = 1;
  let isSideProfile = false;
  let isSegmentedCutout = false;
  let crownBotFrac = 1;
  let crownWidthFrac = 1;
  const baseBrimRatio = BASELINE_BRIM_RATIO[kind] || 1.0;
  const baseCrownHWRatio = spec.targetCrownFrac / (spec.wFactor * 0.70);
  let measuredBrimRatio = baseBrimRatio;
  let measuredCrownHWRatio = baseCrownHWRatio;
  let naturalAspect = baseCrownHWRatio;

  if (loadedImg && imgW >= 16 && imgH >= 16 && typeof document !== 'undefined') {
    try {
      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(imgW, imgH));
      const sw = Math.max(8, Math.round(imgW * scale));
      const sh = Math.max(8, Math.round(imgH * scale));
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = sw;
      srcCanvas.height = sh;
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
      if (sctx) {
        sctx.drawImage(loadedImg, 0, 0, sw, sh);
        let cropped = cropRgbaTight(srcCanvas, 35);
        if (cropped && cropped.w >= 10 && cropped.h >= 10) {
          let analysis = analyzeHeadwearContour(cropped.alpha, cropped.w, cropped.h, kind);
          if (Math.abs(analysis.rollDeg) >= 3.5) {
            rollDeg = analysis.rollDeg;
            const upright = rotateCanvasUpright(cropped.canvas, rollDeg);
            if (upright && upright.w >= 10 && upright.h >= 10) {
              cropped = upright;
              analysis = analyzeHeadwearContour(cropped.alpha, cropped.w, cropped.h, kind);
            }
          }
          isSideProfile = analysis.isSideProfile;
          seamRatio = analysis.seamRatio;
          isSegmentedCutout = Boolean(analysis.isSegmented);
          if (Number.isFinite(analysis.brimToCrownRatio)) {
            measuredBrimRatio = analysis.brimToCrownRatio;
          }
          if (Number.isFinite(analysis.crownHeightToWidthRatio)) {
            measuredCrownHWRatio = analysis.crownHeightToWidthRatio;
          }
          if (kind === 'beanie' && isSegmentedCutout) {
            crownBotFrac = Number.isFinite(analysis.crownBotFrac) ? analysis.crownBotFrac : 1;
            crownWidthFrac = Number.isFinite(analysis.crownWidthFrac) ? analysis.crownWidthFrac : 1;
          }
          if (analysis.hasDownwardVisor) {
            canvas = renderFrontPitchedCapCanvas(cropped.canvas, cropped.alpha, cropped.w, cropped.h, analysis.ySeam);
            foreshortenedVisor = true;
          } else if (kind === 'bandana' || kind === 'headband') {
            canvas = renderCrownBandanaCanvas(cropped.canvas, cropped.alpha, cropped.w, cropped.h, kind);
          } else {
            canvas = cropped.canvas;
          }
          if (canvas && canvas.width > 0 && canvas.height > 0) {
            naturalAspect = canvas.height / canvas.width;
          }
        }
      }
    } catch {
      // CORS-tainted external URL or canvas unsupported -> fall through to proportional box only
      canvas = null;
    }
  } else if (loadedImg && imgW >= 16 && imgH >= 16) {
    // Headless / canvas-less image fallback: still modulate proportions gently from natural aspect
    naturalAspect = clampHW(imgH / imgW, 0.25, 2.0);
    measuredCrownHWRatio = clampHW(naturalAspect, 0.25, 1.8);
    if (kind === 'fedora' || kind === 'cowboy' || kind === 'legionnaire') {
      measuredBrimRatio = clampHW((imgW / imgH) * 0.92, 1.0, 2.6);
    }
  }

  // Modulate wFactor & topFrac smoothly from measured cutout ratios anchored to skull width (`headW`),
  // clamped within realistic per-archetype bounds so wide-brim sun hats look wide, slim beanies hug
  // the skull, and tall crowns are never squashed.
  const brimScale = (isSegmentedCutout || (loadedImg && (kind === 'fedora' || kind === 'cowboy' || kind === 'legionnaire')))
    ? clampHW(Math.pow(measuredBrimRatio / Math.max(0.5, baseBrimRatio), 0.72), 0.78, 1.48)
    : 1.0;
  const effectiveWFactor = clampHW(
    spec.wFactor * (kind === 'beanie' ? (0.94 + 0.06 * brimScale) : brimScale),
    spec.wMin ?? spec.wFactor * 0.85,
    spec.wMax ?? spec.wFactor * 1.35
  );

  const crownDelta = (measuredCrownHWRatio - baseCrownHWRatio);
  const topFracShift = (isSegmentedCutout || loadedImg) && kind !== 'headband'
    ? clampHW(-crownDelta * 0.22, -0.22, 0.09)
    : 0;
  const effectiveTopFrac = clampHW(
    spec.topFrac + topFracShift,
    spec.topMin ?? spec.topFrac - 0.18,
    spec.topMax ?? spec.topFrac + 0.08
  );

  // Compute exact anatomical box in `200 x H` SVG space keeping face & eyes uncovered
  const widthAdjust = isSideProfile && (kind === 'baseball_cap' || kind === 'flat_cap') ? 1.14 : 1.0;
  let targetW = templeW * effectiveWFactor * widthAdjust;
  const topY = yHeadTop + headH * effectiveTopFrac;
  const maxBotY = yHeadTop + headH * spec.maxBotFrac;
  const maxBoxH = Math.max(headH * 0.22, maxBotY - topY);

  let targetH = Math.min(maxBoxH, targetW * naturalAspect);
  let anchorBotY = kind === 'kippah'
    ? Math.min(maxBotY, topY + targetH)
    : maxBotY;
  let finalTopY = Math.max(2, anchorBotY - targetH);

  if (kind === 'beanie' && isSegmentedCutout && canvas && canvas.width > 0 && canvas.height > 0) {
    // Size the beanie so the actual knit crown matches head templeW, letting top pom-poms
    // extend above yHeadTop and hanging earflap cords/tassels drape below the brow cuff line.
    targetW = (templeW * effectiveWFactor) / Math.max(0.55, crownWidthFrac);
    const maxBeanieH = headH * 1.65;
    targetH = Math.min(maxBeanieH, targetW * naturalAspect);
    if (targetW * naturalAspect > maxBeanieH * 1.02) {
      targetW = Math.max(templeW * 0.92, targetH / naturalAspect);
    }
    const cuffYInBox = Math.max(0.35, Math.min(1.0, crownBotFrac)) * targetH;
    finalTopY = Math.max(1, maxBotY - cuffYInBox);
    anchorBotY = finalTopY + targetH;
  } else if (kind === 'beanie' && !canvas && loadedImg && imgW >= 16 && imgH >= 16 && imgH / imgW > 1.05) {
    // CORS-tainted fallback for tall pom-pom / tassel beanies: preserve full skull width
    const imgAspect = Math.min(2.2, imgH / imgW);
    targetH = Math.min(headH * 1.35, targetW * imgAspect);
    finalTopY = Math.max(1, maxBotY - targetH * 0.72);
    anchorBotY = finalTopY + targetH;
  } else if (canvas && canvas.width > 0 && canvas.height > 0 && targetW * naturalAspect > maxBoxH * 1.02) {
    // If an unsegmented photo is very tall relative to skull envelope, constrain width so aspect stays intact
    targetH = maxBoxH;
    targetW = Math.max(templeW * 0.72, Math.min(targetW, targetH / naturalAspect));
    anchorBotY = kind === 'kippah' ? Math.min(maxBotY, topY + targetH) : maxBotY;
    finalTopY = Math.max(2, anchorBotY - targetH);
  }

  const effCx = kind === 'fascinator' ? cx + headW * 0.22 : cx;
  const box = {
    x: Number((effCx - targetW * 0.5).toFixed(2)),
    y: Number(finalTopY.toFixed(2)),
    width: Number(targetW.toFixed(2)),
    height: Number(targetH.toFixed(2)),
    leftPct: `${((effCx / W) * 100).toFixed(2)}%`,
    topPct: `${((finalTopY / H) * 100).toFixed(2)}%`,
    widthPct: `${((targetW / W) * 100).toFixed(2)}%`,
    heightPct: `${((targetH / H) * 100).toFixed(2)}%`,
  };

  const result = {
    canvas,
    box,
    meta: {
      kind,
      rollDeg: Number(rollDeg.toFixed(2)),
      seamRatio: Number(seamRatio.toFixed(3)),
      foreshortenedVisor,
      isSideProfile,
      brimToCrownRatio: Number(measuredBrimRatio.toFixed(3)),
      crownHeightToWidthRatio: Number(measuredCrownHWRatio.toFixed(3)),
      effectiveWFactor: Number(effectiveWFactor.toFixed(3)),
      effectiveTopFrac: Number(effectiveTopFrac.toFixed(3)),
      headW: Number(headW.toFixed(2)),
    },
  };

  if (srcUrl && (canvas || !loadedImg)) {
    if (fittedHeadwear2DCache.size > 80) fittedHeadwear2DCache.clear();
    fittedHeadwear2DCache.set(cacheKey, result);
  }
  return result;
}



