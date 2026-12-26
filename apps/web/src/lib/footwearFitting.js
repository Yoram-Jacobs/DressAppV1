import * as THREE from 'three';
import { buildModularSandalHardware } from './sandalBuilder3D.js';
import {
  FOOT_PROFILE_FEMALE,
  FOOT_PROFILE_MALE,
  SHAFT_PROFILE_FEMALE,
  SHAFT_PROFILE_MALE,
  getFootAnatomy,
} from './avatarAnatomyMath';
import {
  extractShoePhotoLayout,
  shoeUVAnatomical,
  normalizeFlatFootwearSpec,
  normalizeFootwearSpecWithLayout,
  createRealisticFootwearGeometry,
} from './footwearBuilder3D';
import {
  normalizeSlipOnFootwearSpec,
  synthesizeShoeSurfaceBuffers,
  buildShoeSurfaceTextures,
  buildBootSurfaceTextures,
  refineClosedShoeGeometry,
} from './footwearSurfaceSynth';

export {
  FOOT_PROFILE_FEMALE,
  FOOT_PROFILE_MALE,
  SHAFT_PROFILE_FEMALE,
  SHAFT_PROFILE_MALE,
  getFootAnatomy,
  extractShoePhotoLayout,
  shoeUVAnatomical,
  normalizeFlatFootwearSpec,
  normalizeSlipOnFootwearSpec,
  normalizeFootwearSpecWithLayout,
  createRealisticFootwearGeometry,
  refineClosedShoeGeometry,
  synthesizeShoeSurfaceBuffers,
  buildShoeSurfaceTextures,
  buildBootSurfaceTextures,
};

/**
 * Footwear Fitting Deep Module
 *
 * Canonical footwear entrypoint unifying classification, 4-stage spec normalization,
 * heeled foot posing, anatomical shoe/heel/hardware geometry, and shoe surface synthesis.
 */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function sampleProfile(profile, key, value) {
  if (value <= profile[0][key]) return { ...profile[0] };
  const last = profile[profile.length - 1];
  if (value >= last[key]) return { ...last };
  for (let i = 0; i < profile.length - 1; i++) {
    const a = profile[i];
    const b = profile[i + 1];
    if (value >= a[key] && value <= b[key]) {
      const t = (value - a[key]) / (b[key] - a[key]);
      const out = {};
      Object.keys(a).forEach((k) => {
        out[k] = lerp(a[k], b[k], t);
      });
      return out;
    }
  }
  return { ...last };
}

/**
 * Classifies a footwear item from its metadata (name, subcategory, item_type, caption, description)
 * and returns its fit, elevation, and detail parameters.
 * heelHeight is the rise of the heel above the fore-foot platform (metres).
 * soleThickness is the platform/outsole thickness under the fore-foot (metres).
 */
export function resolveFootwearSpec(garment) {
  const text = [
    garment?.name,
    garment?.title,
    garment?.sub_category,
    garment?.subcategory,
    garment?.item_type,
    garment?.category,
    garment?.caption,
    garment?.description,
    garment?.rawItem?.name,
    garment?.rawItem?.title,
    garment?.rawItem?.sub_category,
    garment?.rawItem?.subcategory,
    garment?.rawItem?.item_type,
    garment?.heel_type,
    garment?.heel_height,
    garment?.sole_type,
    garment?.rawItem?.heel_type,
    garment?.rawItem?.heel_height,
    garment?.rawItem?.sole_type,
    garment?.rawItem?.caption,
    garment?.rawItem?.description,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const has = (re) => re.test(text);
  const explicitHeel = Number(garment?.rawItem?.heel_height_cm || garment?.heel_height_cm);
  const explicitPlatform = Number(garment?.rawItem?.platform_height_cm || garment?.platform_height_cm);

  const fa = garment?.footwear_anatomy || garment?.rawItem?.footwear_anatomy || null;
  const faSil = String(fa?.silhouette || '').trim().toLowerCase();
  const faSole = String(fa?.sole_type || garment?.sole_type || garment?.rawItem?.sole_type || '').trim().toLowerCase();
  const faBack = String(fa?.back_style || '').trim().toLowerCase();
  const faHeelCm = Number(fa?.heel_height_cm);
  const faPlatCm = Number(fa?.platform_height_cm);
  const faHw = Array.isArray(fa?.hardware) ? fa.hardware.map((h) => String(h).trim().toLowerCase()) : [];

  const isSandalFromFa = Boolean(faSil && faSil !== 'closed_shoe');
  const isOverTheKnee = !isSandalFromFa && has(/(?:^|[^\p{L}\p{N}])(?:over[-_\s]*the[-_\s]*knee|thigh[-_\s]*high|cuissardes|[הו]?מגפי\s*ירך|מעל\s*הברך)(?=$|[^\p{L}\p{N}])|过膝|ニーハイ|싸이하이/iu);
  const isKneeHigh = !isSandalFromFa && (isOverTheKnee || has(/(?:^|[^\p{L}\p{N}])(?:knee[-_\s]*high|tall\s*boots?|high\s*boots?|riding\s*boots?|wellington|bottes\s*hautes|hohe\s*stiefel|botas\s*altas|[הו]?(?:עד\s*הברך|מגפי\s*ברך|מגפ(?:יים|י)\s*(?:גבוה(?:ים|ות)|ברך|ירך)|גבוה(?:ים|ות)))(?=$|[^\p{L}\p{N}])|长靴|ロングブーツ|롱부츠/iu));
  const isBoot = !isSandalFromFa && (isKneeHigh || has(/(?:^|[^\p{L}\p{N}])(?:boots?|bottes|stiefel|botas|stivali|сапог[иа]?|[הו]?מגפ(?:יים|י)?|جزمة)(?=$|[^\p{L}\p{N}])|靴子|ブーツ|부츠/iu));
  const isAnkleBoot = !isSandalFromFa && !isKneeHigh && has(/(?:^|[^\p{L}\p{N}])(?:ankle[-_\s]*boots?|booties?|chelseas?|chukkas?|desert\s*boots?|combat\s*boots?|dr\.?\s*martens|bottines?|stiefeletten?|botin(?:es)?|ботильон[ыа]?|челси|[הו]?מגפונ(?:ים)?|[הו]?צ['’׳]?לסי|[הו]?צ['’׳]?אקה|[הו]?קרסול)(?=$|[^\p{L}\p{N}])|短靴|切尔西|ショートブーツ|サイドゴア/iu);
  const isEffectiveBoot = isBoot && !isAnkleBoot;
  const isSandal = isSandalFromFa || has(/(?:^|[^\p{L}\p{N}])(?:sandals?|flip[-_\s]*flops?|slides?|mules?|sandales?|sandalias?|сандал(?:ии|ей|и)?|босоножк\p{L}*|[הו]?סנדל(?:ים|י)?|[הו]?כפכפ(?:ים|י)?|صنادل|صندل)(?=$|[^\p{L}\p{N}])|凉鞋|サンダル|샌들/iu);
  const isDressOxford = !isSandal && has(/(?:^|[^\p{L}\p{N}])(?:oxfords?|derb(?:y|ies)|brogues?|dress\s*shoes?|[הו]?אוקספורד|נעלי\s*אלגנט)(?=$|[^\p{L}\p{N}])/iu);
  const isPatent = has(/(?:^|[^\p{L}\p{N}])(?:patent|glossy|lacquer|לקה)(?=$|[^\p{L}\p{N}])/iu);
  const isLoaferOrOxford = isDressOxford || (!isSandal && has(/(?:^|[^\p{L}\p{N}])(?:loafers?|moccasins?|[הו]?מוקסינ(?:ים)?)(?=$|[^\p{L}\p{N}])/iu));
  const isSneaker = !isSandal && !isBoot && !isAnkleBoot && (
    has(/(?:^|[^\p{L}\p{N}])(?:sneakers?|trainers?|running(?:\s*shoes?)?|joggers?|jogging(?:\s*shoes?)?|tennis(?:\s*shoes?)?|athletic(?:\s*shoes?)?|sports?(?:\s*shoes?)?|cross[-\s]*trainers?|gym\s*shoes?|hiking\s*shoes?|trail\s*shoes?|trekking\s*shoes?|basketball\s*shoes?|safety\s*shoes?|work\s*shoes?|walking\s*shoes?|skate\s*shoes?|canvas\s*shoes?|plimsolls?|baskets?|zapatillas?|deportivas?|chaussures?\s*de\s*sport|laufschuhe?|sportschuhe?|turnschuhe?|кроссовк[иа]?|бегов\p{L}*|[הו]?סניקרס|נעלי\s*ספורט|נעלי\s*ריצה|נעלי\s*בטיחות|נעלי\s*עבודה|נעלי\s*הליכה|נעלי\s*טיולים|נעלי\s*שטח|נעלי\s*התעמלות|נעלי\s*אימון|נעלי\s*טניס)(?=$|[^\p{L}\p{N}])|运动鞋|スニーカー|스니커즈/iu) ||
    (!isLoaferOrOxford && (faSole === 'athletic' || faSole === 'lug_sole'))
  );
  const isPlatform = faSole === 'flatform' || (Number.isFinite(faPlatCm) && faPlatCm >= 2.2) || has(/(?:^|[^\p{L}\p{N}])(?:platforms?|flatforms?|creepers?|chunky|lug\s*soles?|[הו]?פלטפורמ(?:ה|ות)?|סוליה\s*עבה)(?=$|[^\p{L}\p{N}])|厚底|プラットフォーム|통굽/iu);
  const isFlatSoleAnatomy = faSole === 'flat_leather' || faSole === 'flatform' || faSole === 'contoured_cork' || faSole === 'athletic' || faSole === 'lug_sole';
  const isFlatSandalArchetype = faSil === 'thong_flipflop' || faSil === 'slide_single' || faSil === 'slide_double' || faSil === 'sport_velcro' || faSil === 'fisherman';
  const hasExplicitFlatWord = has(/(?:^|[^\p{L}\p{N}])(?:flats?|flat\s*sole|no\s*heel|zero\s*drop|barefoot|birkenstock|flip[-_\s]*flops?|slides?|espadrilles?|ballerina|ballet|שטוח(?:ה|ים|ות)?|ללא\s*עקב|בלי\s*עקב|כפכפ(?:ים|י)?|בלרינה)(?=$|[^\p{L}\p{N}])/iu);
  const hasExplicitRaisedHeelWord = has(/(?:^|[^\p{L}\p{N}])(?:heels?|heeled|high.?heel(?:ed|s)?|stilettos?|kittens?|wedges?|pumps?|courts?|talons?|tac[oó]n(?:es)?|tacc(?:o|hi)|abs[aä]tz(?:e)?|каблук\p{L}*|[הו]?עקב(?:ים)?|טריז|סטילטו|كعب)(?=$|[^\p{L}\p{N}])|高跟|ヒール|하이힐/iu);

  const shouldFlattenHeelCm = (cm) =>
    !hasExplicitRaisedHeelWord && (
      ((isFlatSoleAnatomy || isSneaker || isPlatform || isFlatSandalArchetype || hasExplicitFlatWord) && cm <= 5.5) ||
      (faSole !== 'stiletto' && faSole !== 'wedge' && faSole !== 'block_heel' && cm <= 3.5)
    );

  let heelHeight = 0;
  if (fa?.heel_height_cm != null && Number.isFinite(faHeelCm) && faHeelCm >= 0) {
    if (!shouldFlattenHeelCm(faHeelCm)) {
      heelHeight = Math.min(0.15, faHeelCm / 100);
    }
  } else if (faSole === 'stiletto' || has(/(?:^|[^\p{L}\p{N}])(?:stilettos?|[הו]?סטילטו)(?=$|[^\p{L}\p{N}])/iu)) heelHeight = 0.10;
  else if (has(/(?:^|[^\p{L}\p{N}])kitten(?:\s*heels?)?(?=$|[^\p{L}\p{N}])/iu)) heelHeight = 0.045;
  else if (faSole === 'wedge' || has(/(?:^|[^\p{L}\p{N}])(?:wedges?|[הו]?טריז)(?=$|[^\p{L}\p{N}])/iu)) heelHeight = 0.075;
  else if (faSole === 'block_heel' || has(/(?:^|[^\p{L}\p{N}])(?:block\s*heels?|chunky\s*heels?|stacked\s*heels?|עקב\s*רחב)(?=$|[^\p{L}\p{N}])/iu)) heelHeight = 0.065;
  else if (hasExplicitRaisedHeelWord) heelHeight = 0.085;
  // Flat platform sandals/shoes elevate the entire sole (soleThickness) without tilting the heel above the forefoot.

  if (Number.isFinite(explicitHeel) && explicitHeel > 0) {
    if (!shouldFlattenHeelCm(explicitHeel)) {
      heelHeight = Math.min(0.14, explicitHeel / 100);
    }
  }
  // Only boots (normalized later for flat Chelsea/pull-on boots) carry a default modest heel; flat sneakers/oxfords/sandals stay flat.
  if ((isEffectiveBoot || isAnkleBoot) && heelHeight === 0 && !hasExplicitFlatWord && !isFlatSoleAnatomy && !isPlatform) {
    heelHeight = 0.028;
  }

  const heelStyle = (faSole === 'stiletto' || has(/(?:^|[^\p{L}\p{N}])(?:stilettos?|[הו]?סטילטו|kitten)(?=$|[^\p{L}\p{N}])/iu)) ? 'stiletto'
    : (faSole === 'wedge' || has(/(?:^|[^\p{L}\p{N}])(?:wedges?|[הו]?טריז)(?=$|[^\p{L}\p{N}])/iu)) ? 'wedge'
      : isPlatform ? 'platform'
        : 'block';

  let kind = 'flat';
  let collar = 0.095;
  let soleThickness = 0.016;
  if (isEffectiveBoot) {
    kind = 'boot';
    collar = isOverTheKnee ? 0.62 : (isKneeHigh ? 0.48 : 0.40);
    soleThickness = isPlatform ? 0.038 : 0.022;
  } else if (isAnkleBoot) {
    kind = 'ankle_boot';
    collar = 0.135;
    soleThickness = isPlatform ? 0.038 : 0.020;
  } else if (isSneaker) {
    kind = 'sneaker';
    collar = 0.105;
    soleThickness = isPlatform ? 0.038 : 0.024;
  } else if (isSandal) {
    kind = 'sandal';
    collar = 0.065;
    soleThickness = isPlatform ? 0.036 : (faSole === 'contoured_cork' ? 0.020 : (heelHeight >= 0.04 ? 0.010 : 0.014));
  } else if (isLoaferOrOxford) {
    kind = 'loafer';
    collar = isDressOxford && !isPlatform && heelHeight < 0.04 ? 0.076 : 0.092;
    soleThickness = isPlatform ? 0.034 : (isDressOxford ? 0.015 : 0.018);
  }

  if (heelHeight >= 0.04 && (kind === 'flat' || kind === 'loafer')) {
    kind = 'heel';
    collar = 0.082;
    soleThickness = isPlatform ? 0.034 : 0.012;
  } else if (isPlatform && soleThickness < 0.034) {
    soleThickness = 0.038;
  }

  if (Number.isFinite(faPlatCm) && faPlatCm > 0) {
    soleThickness = Math.min(0.08, Math.max(0.012, faPlatCm / 100));
  } else if (Number.isFinite(explicitPlatform) && explicitPlatform > 0) {
    soleThickness = Math.min(0.08, Math.max(0.012, explicitPlatform / 100));
  } else if (heelHeight === 0 && Number.isFinite(faHeelCm) && faHeelCm > 0 && faHeelCm <= 5.5 && (isFlatSoleAnatomy || isSneaker || isPlatform)) {
    const cap = kind === 'sandal' ? 0.032 : 0.055;
    soleThickness = Math.max(soleThickness, Math.min(cap, faHeelCm / 100));
  }

  const hasTongue = kind === 'sneaker' || kind === 'loafer' || kind === 'ankle_boot' || kind === 'boot';
  const hasWelt = true;
  const hasRingHardware = faHw.includes('metal_ring') ||
    has(/(?:^|[^\p{L}\p{N}])(?:rings?|o-rings?|metal(?:lic)?\s*rings?|double\s*rings?|ring[-_\s]*details?|ring[-_\s]*ornaments?|ring[-_\s]*sandals?|[הו]?(?:טבעת|טבעות|חישוק|חישוקים)|кольц\p{L}*|boucle\s*anneau|anneau|anillo)(?=$|[^\p{L}\p{N}])/iu);
  const hasStuds = faHw.includes('micro_studs') ||
    has(/(?:micro[-_\s]?studs?|studded|rivet(?:s|ed)?|ניטים|משובץ)/iu);
  const hasBuckle = faHw.includes('buckle') || faHw.includes('ankle_buckle') ||
    has(/(?:^|[^\p{L}\p{N}])(?:buckles?|buckled|[הו]?(?:אבזם|אבזמים))(?=$|[^\p{L}\p{N}])/iu);
  const isFlipFlop = faSil === 'thong_flipflop' || has(/(?:^|[^\p{L}\p{N}])(?:flip[-_\s]*flops?|thongs?|tong|chanclas?|[הו]?(?:כפכף\s*אצבע|כפכפי\s*אצבע))(?=$|[^\p{L}\p{N}])/iu);
  const hasAnkleStrap = faBack === 'ankle_strap' || faSil === 'ankle_strap' || has(/(?:^|[^\p{L}\p{N}])(?:ankle[-_\s]*straps?|strappy|[הו]?(?:רצועת\s*קרסול|רצועה\s*בקרסול))(?=$|[^\p{L}\p{N}])/iu);
  const hasExplicitNoHardware = faHw.includes('none') || has(/(?:^|[^\p{L}\p{N}])(?:no\s*buckle|buckleless|slip[-\s]*on|lace[-\s]*up|tie[-\s]*up|wrap[-\s]*around|ללא\s*אבזם|קשירה)(?=$|[^\p{L}\p{N}])/iu);

  const isPeepToe = has(/(?:^|[^\p{L}\p{N}])(?:peep[-\s]*toe|open[-\s]*toe|פיפ\s*טואו|בוהן\s*פתוחה|bout\s*ouvert|boca\s*de\s*pez)(?=$|[^\p{L}\p{N}])/iu);
  const isSlingback = faBack === 'slingback' || faSil === 'slingback' || has(/(?:^|[^\p{L}\p{N}])(?:slingbacks?|sling[-\s]*backs?|סלינגבק|עקב\s*פתוח|עקב\s*רצועה)(?=$|[^\p{L}\p{N}])/iu);
  const isMaryJane = has(/(?:^|[^\p{L}\p{N}])(?:mary[-\s]*janes?|מרי\s*ג['’׳]?יין)(?=$|[^\p{L}\p{N}])/iu);
  const isPointedExplicit = has(/(?:^|[^\p{L}\p{N}])(?:pointed[-\s]*toe|pointy|almond[-\s]*toe|מחודד\p{L}*|שפיץ|pointu\p{L}*|puntiagud\p{L}*|spitz\p{L}*|остронос\p{L}*|尖头|ポインテッド)(?=$|[^\p{L}\p{N}])/iu);
  const isSquareExplicit = has(/(?:^|[^\p{L}\p{N}])(?:square[-\s]*toe|chisel[-\s]*toe|מרובע\p{L}*|קצה\s*מרובע|bout\s*carr[ée]|cuadrad\p{L}*|квадрат\p{L}*|方头|スクエア)(?=$|[^\p{L}\p{N}])/iu);
  const isRoundExplicit = has(/(?:^|[^\p{L}\p{N}])(?:round[-\s]*toe|עגול\p{L}*|קצה\s*עגול|bout\s*rond|redond\p{L}*|кругл\p{L}*|圆头)(?=$|[^\p{L}\p{N}])/iu);
  const isPointedImplicit = !isSandal && (heelStyle === 'stiletto' || has(/(?:^|[^\p{L}\p{N}])(?:pumps?|court\s*shoes?)(?=$|[^\p{L}\p{N}])/iu));
  const isRoundImplicit = has(/(?:^|[^\p{L}\p{N}])(?:ballet|ballerina|mary[-\s]*janes?|בלרינה)(?=$|[^\p{L}\p{N}])/iu);
  const toeShape = (fa?.toe_style === 'square' || (isSquareExplicit && !isRoundExplicit))
    ? 'square'
    : (fa?.toe_style === 'pointed' || isPointedExplicit || (isPointedImplicit && !isRoundExplicit && !isRoundImplicit && !isSquareExplicit))
      ? 'pointed'
      : (isDressOxford && !isRoundExplicit && !isSquareExplicit && !isPointedExplicit)
        ? 'almond'
        : 'round';

  let sandalStyle = null;
  if (kind === 'sandal') {
    if (faSil === 't_strap' || faSil === 'thong_flipflop') sandalStyle = 'tstrap';
    else if (faSil === 'ankle_strap' || faBack === 'ankle_strap') sandalStyle = 'ankle_strap';
    else if (faSil === 'wedge_sandal') sandalStyle = 'wedge';
    else if (faSil === 'slide_single' || faSil === 'slide_double' || faSil === 'criss_cross' || faSil === 'sport_velcro') sandalStyle = 'slide';
    else if (has(/thong|t[-_\s]*strap|flip.?flop|toe.?post|אצבע/)) sandalStyle = 'tstrap';
    else if (has(/slide|mule|סלייד|כפכף/)) sandalStyle = 'slide';
    else if (heelHeight >= 0.035 || hasAnkleStrap) sandalStyle = 'ankle_strap';
  }

  return {
    kind,
    isDressOxford,
    isPatent,
    sandalStyle,
    footwearAnatomy: fa,
    hasRingHardware,
    hasStuds,
    hasBuckle,
    hasExplicitNoHardware,
    hardwareTone: hasStuds && !hasRingHardware && !hasBuckle ? 'brass' : 'silver',
    isFlipFlop,
    hasAnkleStrap,
    isPeepToe,
    isSlingback,
    isMaryJane,
    toeShape,
    heelHeight,
    heelStyle,
    collar,
    soleThickness,
    isPlatform,
    hasTongue,
    hasWelt,
  };
}

/**
 * Computes the rigid foot pose for a given heel height and platform/sole thickness.
 * The foot pivots about the ball of the foot so the heel rises by heelHeight;
 * the whole avatar and outfit are elevated above the floor plane by groupLift = lift + soleThickness.
 */
export function computeFootPose(isMale, heelHeight = 0, soleThickness = 0) {
  const a = getFootAnatomy(isMale);
  const lever = a.ballZ - a.heelContactZ;
  const theta = heelHeight > 0 ? Math.asin(Math.min(0.85, heelHeight / lever)) : 0;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const dz0 = a.ankleZ - a.ballZ;
  const dy0 = a.ankleY;
  const ankleY2 = dy0 * c - dz0 * s;
  const ankleZ2 = a.ballZ + dz0 * c + dy0 * s;
  const lift = Math.max(0, ankleY2 - a.ankleY);
  const shiftZ = ankleZ2 - a.ankleZ;
  const effectiveSole = Math.max(0, Number(soleThickness) || 0);
  return {
    active: theta > 1e-4,
    elevated: (lift + effectiveSole) > 1e-4,
    theta,
    cos: c,
    sin: s,
    lift,
    shiftZ,
    soleThickness: effectiveSole,
    heelHeight,
    groupLift: lift + effectiveSole,
    anatomy: a,
  };
}

/**
 * Per-vertex blend weights for the foot pose (computed in base coordinates).
 */
function poseWeights(x, y, z, a) {
  if (Math.abs(x) < 0.05 || y > a.ankleY + 0.06) return null;
  const wFoot = smoothstep(a.ankleY + 0.055, a.ankleY - 0.005, y);
  if (wFoot <= 0) return null;
  const wToe = smoothstep(a.ballZ - 0.012, a.ballZ + 0.02, z);
  return { wFoot, wToe };
}

/**
 * Applies the foot pose to a point (base coords) and writes into out.
 * Returns the linear part blend factor so callers can transform deltas.
 */
export function poseFootPoint(x, y, z, pose, out) {
  out.x = x; out.y = y; out.z = z;
  if (!pose?.active) return null;
  const a = pose.anatomy;
  const w = poseWeights(x, y, z, a);
  if (!w) return null;
  const { cos: c, sin: s, lift, shiftZ } = pose;
  // Foot transform: rotate about ball pivot (y=0, z=ballZ), then re-anchor ankle
  const dz = z - a.ballZ;
  const fy = y * c - dz * s - lift;
  const fz = a.ballZ + dz * c + y * s - shiftZ;
  // Toe transform: stay flat, translate with the ball
  const ty = y - lift;
  const tz = z - shiftZ;
  const py = lerp(fy, ty, w.wToe);
  const pz = lerp(fz, tz, w.wToe);
  out.y = lerp(y, py, w.wFoot);
  out.z = lerp(z, pz, w.wFoot);
  return w;
}

/** Transforms a displacement vector (dy, dz) with the blended linear part. */
function poseDelta(dy, dz, w, pose) {
  const { cos: c, sin: s } = pose;
  const ry = dy * c - dz * s;
  const rz = dz * c + dy * s;
  const fy = lerp(ry, dy, w.wToe);
  const fz = lerp(rz, dz, w.wToe);
  return [lerp(dy, fy, w.wFoot), lerp(dz, fz, w.wFoot)];
}

/**
 * Re-poses an avatar mesh geometry in place (positions + relative morph
 * target deltas). Pass a fresh clone of the original geometry.
 */
export function poseAvatarGeometry(geometry, pose) {
  if (!geometry || !pose?.active) return geometry;
  const pos = geometry.attributes.position;
  const morphs = geometry.morphAttributes?.position || [];
  const relative = geometry.morphTargetsRelative !== false;
  const out = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const w = poseFootPoint(x, y, z, pose, out);
    if (!w) continue;
    pos.setXYZ(i, out.x, out.y, out.z);
    for (let m = 0; m < morphs.length; m++) {
      const attr = morphs[m];
      if (relative) {
        const [dy, dz] = poseDelta(attr.getY(i), attr.getZ(i), w, pose);
        attr.setY(i, dy);
        attr.setZ(i, dz);
      }
    }
  }
  pos.needsUpdate = true;
  morphs.forEach((m) => { m.needsUpdate = true; });
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Applies the foot pose to every vertex of a (garment) geometry. */
export function poseGeometry(geometry, pose) {
  if (!geometry || !pose?.active) return geometry;
  const out = geometry.clone();
  const pos = out.attributes.position;
  const p = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < pos.count; i++) {
    poseFootPoint(pos.getX(i), pos.getY(i), pos.getZ(i), pose, p);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  pos.needsUpdate = true;
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

/**
 * Builds sculpted heel pillars (slender curved stilettos, rounded block heels, or
 * contoured arch-hugging wedges) for heeled footwear in the posed, lifted local frame.
 * Returns null for flat footwear without heel elevation.
 */
export function createHeelGeometry({ isMale: _isMale = false, spec, pose } = {}) {
  if (!pose?.active || !spec || spec.heelHeight < 0.02 || spec.heelStyle === 'platform') return null;
  const supportsStandaloneHeel =
    spec.kind === 'heel' ||
    spec.kind === 'sandal' ||
    (spec.heelHeight >= 0.035 && (spec.kind === 'boot' || spec.kind === 'ankle_boot' || spec.kind === 'loafer'));
  if (!supportsStandaloneHeel) {
    return null;
  }
  const a = pose.anatomy;
  const floorY = -pose.groupLift;
  const verts = [];
  const uvs = [];
  const indices = [];
  const p = { x: 0, y: 0, z: 0 };
  const pArch = { x: 0, y: 0, z: 0 };

  const nRadial = 16;

  [-1, 1].forEach((side) => {
    const prof = sampleProfile(a.profile, 'z', a.heelContactZ);
    const cx = side * (prof.x0 + prof.x1) / 2;
    // Top of the heel: underside of the posed outsole at the heel contact
    poseFootPoint(cx, -spec.soleThickness, a.heelContactZ, pose, p);
    const topY = p.y;
    const topZ = p.z;
    const spanY = topY - floorY;
    if (spanY < 0.01) return;

    const isStiletto = spec.heelStyle === 'stiletto';
    const isWedge = spec.heelStyle === 'wedge';
    const isKitten = isStiletto && spec.heelHeight <= 0.056;

    if (isWedge) {
      // Sculpted wedge sole hugging the posed outsole from rear heel forward to midfoot/ball arch
      const zArchLocal = lerp(a.heelContactZ, a.ballZ, 0.92);
      poseFootPoint(cx, -spec.soleThickness, zArchLocal, pose, pArch);
      const profArch = sampleProfile(a.profile, 'z', zArchLocal);
      const archHalfW = Math.max(0.026, (profArch.x1 - profArch.x0) * 0.48);
      const heelHalfW = Math.max(0.025, (prof.x1 - prof.x0) * 0.46);

      const nRows = 5;
      const stride = nRadial + 1;
      const base = verts.length / 3;
      const rearZTop = topZ - 0.024;
      const frontZTop = pArch.z;
      const rearZBot = topZ - 0.017;
      const frontZBot = lerp(topZ + 0.025, pArch.z, 0.62);

      for (let r = 0; r <= nRows; r++) {
        const vT = r / nRows; // 0 = floor base, 1 = top outsole seat
        const yEdgeFront = lerp(floorY, pArch.y + 0.004, vT);
        const yEdgeBack = lerp(floorY, topY + 0.004, vT);
        const zBack = lerp(rearZBot, rearZTop, Math.pow(vT, 0.85));
        const zFront = lerp(frontZBot, frontZTop, Math.pow(vT, 1.35));
        const hw = lerp(heelHalfW * 0.90, Math.max(heelHalfW, archHalfW), vT);
        for (let c = 0; c <= nRadial; c++) {
          const th = (c / nRadial) * Math.PI * 2;
          const sinT = Math.sin(th);
          const cosT = Math.cos(th);
          const zNorm = cosT * 0.5 + 0.5; // 0 = rear heel, 1 = front arch
          const x = cx + sinT * hw * (0.94 + 0.06 * zNorm);
          const z = lerp(zBack, zFront, zNorm);
          const y = lerp(yEdgeBack, yEdgeFront, zNorm);
          verts.push(x, y, z);
          uvs.push(lerp(0.25, 0.75, c / nRadial), lerp(0.15, 0.85, vT));
        }
      }
      for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nRadial; c++) {
          const v0 = base + r * stride + c;
          const v1 = v0 + 1;
          const v2 = v0 + stride;
          const v3 = v2 + 1;
          indices.push(v0, v1, v2, v1, v3, v2);
        }
      }
      const botCenter = verts.length / 3;
      verts.push(cx, floorY, (rearZBot + frontZBot) * 0.5);
      uvs.push(0.5, 0.2);
      for (let c = 0; c < nRadial; c++) {
        indices.push(botCenter, base + c + 1, base + c);
      }
      const topRowBase = base + nRows * stride;
      const topCenter = verts.length / 3;
      verts.push(cx, (topY + pArch.y) * 0.5 + 0.004, (rearZTop + frontZTop) * 0.5);
      uvs.push(0.5, 0.8);
      for (let c = 0; c < nRadial; c++) {
        indices.push(topCenter, topRowBase + c, topRowBase + c + 1);
      }
      return;
    }

    // Sculpted multi-ring Stiletto / Kitten / Rounded-Block heel post
    const tSteps = isStiletto ? [0, 0.14, 0.34, 0.60, 0.85, 1.0] : [0, 0.32, 0.72, 1.0];
    const nRows = tSteps.length - 1;
    const stride = nRadial + 1;
    const sideStart = verts.length / 3;

    const topSeatY = topY + 0.005;
    const tipZShift = isKitten ? -0.004 : isStiletto ? -0.001 : 0.000;

    for (let r = 0; r <= nRows; r++) {
      const t = tSteps[r]; // 0 = floor tip -> 1 = outsole seat
      const y = lerp(floorY, topSeatY, t);
      const tFromTop = 1 - t;
      let rx;
      let rz;
      let zOffset;
      let squircleExp;

      if (isStiletto) {
        const flare = Math.pow(Math.max(0, 1 - tFromTop / 0.42), 2.1);
        const rTip = isKitten ? 0.0048 : 0.0041;
        rx = lerp(rTip, isKitten ? 0.0125 : 0.0140, flare);
        rz = lerp(rTip * 1.08, isKitten ? 0.0145 : 0.0165, flare);
        zOffset = lerp(tipZShift, 0.003, flare);
        squircleExp = 1.0;
      } else {
        rx = lerp(0.0175, 0.0225, Math.pow(t, 0.8));
        rz = lerp(0.0195, 0.0245, Math.pow(t, 0.8));
        zOffset = lerp(-0.001, 0.002, t);
        squircleExp = 0.72;
      }

      for (let c = 0; c <= nRadial; c++) {
        const th = (c / nRadial) * Math.PI * 2;
        const sinT = Math.sin(th);
        const cosT = Math.cos(th);
        const xDir = squircleExp === 1 ? sinT : Math.sign(sinT) * Math.pow(Math.abs(sinT), squircleExp);
        const zDir = squircleExp === 1 ? cosT : Math.sign(cosT) * Math.pow(Math.abs(cosT), squircleExp);
        verts.push(cx + xDir * rx, y, topZ + zOffset + zDir * rz);
        uvs.push(lerp(0.25, 0.75, c / nRadial), lerp(0.15, 0.85, t));
      }
    }

    for (let r = 0; r < nRows; r++) {
      for (let c = 0; c < nRadial; c++) {
        const v0 = sideStart + r * stride + c;
        const v1 = v0 + 1;
        const v2 = v0 + stride;
        const v3 = v2 + 1;
        indices.push(v0, v1, v2, v1, v3, v2);
      }
    }

    const botCapRing = verts.length / 3;
    for (let c = 0; c <= nRadial; c++) {
      const src = (sideStart + c) * 3;
      verts.push(verts[src], verts[src + 1], verts[src + 2]);
      uvs.push(0.5, 0.2);
    }
    const botCenter = verts.length / 3;
    verts.push(cx, floorY, topZ + tipZShift);
    uvs.push(0.5, 0.2);
    for (let c = 0; c < nRadial; c++) {
      indices.push(botCenter, botCapRing + c + 1, botCapRing + c);
    }

    const topCapRing = verts.length / 3;
    const topSrcStart = sideStart + nRows * stride;
    for (let c = 0; c <= nRadial; c++) {
      const src = (topSrcStart + c) * 3;
      verts.push(verts[src], verts[src + 1], verts[src + 2]);
      uvs.push(0.5, 0.8);
    }
    const topCenter = verts.length / 3;
    verts.push(cx, topSeatY, topZ + 0.002);
    uvs.push(0.5, 0.8);
    for (let c = 0; c < nRadial; c++) {
      indices.push(topCenter, topCapRing + c, topCapRing + c + 1);
    }
  });

  if (verts.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted 3D metallic hardware (rings, micro-studs, buckles)
 * via the modular sandal kit. Returns `null` when plain/minimalist.
 */
export function createFootwearHardwareGeometry({ isMale = false, spec, layout, pose } = {}) {
  let geo = buildModularSandalHardware({ isMale, spec, layout });
  if (!geo) return null;
  if (pose?.active) {
    geo = poseGeometry(geo, pose);
  } else {
    geo.computeBoundingSphere();
  }
  return geo;
}

/**
 * Single deep footwear classification & 4-stage normalization seam:
 * metadata classification -> flat-footwear sole clamping -> slip-on collar shaping -> photo layout refinement.
 */
export function resolveNormalizedFootwearSpec(garment, { garmentText = '', photoLayout = null } = {}) {
  if (!garment) return null;
  const raw = resolveFootwearSpec(garment);
  const flatNormalized = normalizeFlatFootwearSpec(raw, garmentText);
  const slipOnNormalized = normalizeSlipOnFootwearSpec(flatNormalized, garmentText);
  return normalizeFootwearSpecWithLayout(slipOnNormalized, photoLayout, garmentText);
}
