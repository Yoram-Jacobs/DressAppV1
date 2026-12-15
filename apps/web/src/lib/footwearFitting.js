import * as THREE from 'three';
import { buildModularSandalHardware } from './sandalBuilder3D.js';

/**
 * Footwear Fit
 *
 * Fits detailed 3D footwear around the avatar's actual feet (completely enclosing
 * the sole and covering the feet with zero skin show-through) and, for platform
 * and high-heeled shoes, elevates and re-poses the avatar: the heel is raised,
 * the foot pivots about the ball of the foot, toes stay flat on the platform/sole,
 * and the whole body is elevated above the floor plane.
 *
 * All profiles are measured from avatar_female_1.glb / avatar_male_1.glb
 * (base, un-morphed coordinates, metres, avatar facing +Z). Profiles describe
 * the +X foot; the other foot is mirrored.
 */

export const FOOT_PROFILE_FEMALE = [
  { z: -0.013, x0: 0.144, x1: 0.181, top: 0.124 },
  { z: 0.005, x0: 0.134, x1: 0.195, top: 0.129 },
  { z: 0.023, x0: 0.134, x1: 0.205, top: 0.129 },
  { z: 0.041, x0: 0.135, x1: 0.205, top: 0.124 },
  { z: 0.059, x0: 0.137, x1: 0.208, top: 0.129 },
  { z: 0.077, x0: 0.140, x1: 0.212, top: 0.117 },
  { z: 0.095, x0: 0.141, x1: 0.214, top: 0.093 },
  { z: 0.113, x0: 0.137, x1: 0.215, top: 0.072 },
  { z: 0.131, x0: 0.131, x1: 0.216, top: 0.056 },
  { z: 0.149, x0: 0.125, x1: 0.216, top: 0.050 },
  { z: 0.167, x0: 0.125, x1: 0.215, top: 0.038 },
  { z: 0.185, x0: 0.125, x1: 0.215, top: 0.029 },
  { z: 0.203, x0: 0.130, x1: 0.213, top: 0.023 },
  { z: 0.221, x0: 0.131, x1: 0.203, top: 0.020 },
  { z: 0.239, x0: 0.134, x1: 0.172, top: 0.017 },
];

export const FOOT_PROFILE_MALE = [
  { z: -0.070, x0: 0.133, x1: 0.173, top: 0.060 },
  { z: -0.051, x0: 0.117, x1: 0.183, top: 0.128 },
  { z: -0.032, x0: 0.107, x1: 0.192, top: 0.121 },
  { z: -0.013, x0: 0.107, x1: 0.192, top: 0.118 },
  { z: 0.006, x0: 0.113, x1: 0.194, top: 0.125 },
  { z: 0.025, x0: 0.118, x1: 0.196, top: 0.128 },
  { z: 0.044, x0: 0.115, x1: 0.200, top: 0.103 },
  { z: 0.063, x0: 0.108, x1: 0.200, top: 0.081 },
  { z: 0.082, x0: 0.098, x1: 0.201, top: 0.071 },
  { z: 0.101, x0: 0.096, x1: 0.201, top: 0.058 },
  { z: 0.120, x0: 0.096, x1: 0.200, top: 0.044 },
  { z: 0.140, x0: 0.099, x1: 0.201, top: 0.033 },
  { z: 0.159, x0: 0.098, x1: 0.200, top: 0.024 },
  { z: 0.178, x0: 0.100, x1: 0.185, top: 0.019 },
  { z: 0.197, x0: 0.105, x1: 0.149, top: 0.017 },
];

// Lower-leg cross sections used for boot shafts (+X leg)
const SHAFT_PROFILE_FEMALE = [
  { y: 0.10, cx: 0.166, rx: 0.032, cz: 0.035, rz: 0.048 },
  { y: 0.20, cx: 0.165, rx: 0.035, cz: 0.028, rz: 0.044 },
  { y: 0.35, cx: 0.151, rx: 0.052, cz: 0.020, rz: 0.056 },
  { y: 0.48, cx: 0.131, rx: 0.058, cz: 0.032, rz: 0.063 },
  { y: 0.56, cx: 0.123, rx: 0.058, cz: 0.042, rz: 0.060 },
  { y: 0.68, cx: 0.113, rx: 0.072, cz: 0.038, rz: 0.077 },
];
const SHAFT_PROFILE_MALE = [
  { y: 0.10, cx: 0.142, rx: 0.038, cz: -0.002, rz: 0.052 },
  { y: 0.20, cx: 0.148, rx: 0.040, cz: 0.005, rz: 0.048 },
  { y: 0.35, cx: 0.142, rx: 0.056, cz: 0.012, rz: 0.060 },
  { y: 0.48, cx: 0.139, rx: 0.058, cz: -0.004, rz: 0.070 },
  { y: 0.56, cx: 0.120, rx: 0.059, cz: 0.020, rz: 0.071 },
  { y: 0.68, cx: 0.111, rx: 0.074, cz: 0.039, rz: 0.081 },
];

export function getFootAnatomy(isMale) {
  if (isMale) {
    return {
      profile: FOOT_PROFILE_MALE,
      shaft: SHAFT_PROFILE_MALE,
      heelZ: -0.070,
      toeZ: 0.197,
      ballZ: 0.122,
      heelContactZ: -0.048,
      ankleY: 0.085,
      ankleZ: -0.005,
      soleBottomY: -0.0061,
    };
  }
  return {
    profile: FOOT_PROFILE_FEMALE,
    shaft: SHAFT_PROFILE_FEMALE,
    heelZ: -0.013,
    toeZ: 0.239,
    ballZ: 0.168,
    heelContactZ: 0.008,
    ankleY: 0.085,
    ankleZ: 0.035,
    soleBottomY: -0.0061,
  };
}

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
  const isLoaferOrOxford = !isSandal && has(/(?:^|[^\p{L}\p{N}])(?:loafers?|oxfords?|derb(?:y|ies)|brogues?|moccasins?|dress\s*shoes?|[הו]?מוקסינ(?:ים)?|[הו]?אוקספורד|נעלי\s*אלגנט)(?=$|[^\p{L}\p{N}])/iu);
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
    collar = 0.092;
    soleThickness = isPlatform ? 0.034 : 0.018;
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
 * Maps a point on the shoe to texture coordinates according to the
 * product-photo layout (pair top view, single top view, or single side view).
 */
function shoeUV(side, x, y, z, frame, layout) {
  const { x0, x1, z0, z1, yTop } = frame;
  const clamp01 = (t) => Math.max(0, Math.min(1, t));
  const along = clamp01((z - z0) / (z1 - z0)); // 0 heel -> 1 toe
  const across = clamp01((x - x0) / (x1 - x0)); // 0 at -X edge -> 1 at +X edge
  const mode = layout?.mode || 'top';
  const full = { u0: 0, u1: 1, v0: 0, v1: 1 };

  // Inset the box slightly so edge samples land on the shoe, not the background
  const inset = (bx) => {
    const du = (bx.u1 - bx.u0) * 0.04;
    const dv = (bx.v1 - bx.v0) * 0.03;
    return { u0: bx.u0 + du, u1: bx.u1 - du, v0: bx.v0 + dv, v1: bx.v1 - dv };
  };

  if (mode === 'side') {
    const bx = inset(layout?.box || full);
    const toeLeft = layout?.toeLeft !== false;
    const u = toeLeft ? 1 - along : along;
    const h = clamp01(y / Math.max(0.04, yTop));
    return [bx.u0 + u * (bx.u1 - bx.u0), bx.v0 + h * (bx.v1 - bx.v0)];
  }

  // Top view: in catalog photos, toes point UP toward the top of the photo (v1),
  // and the heel opening points DOWN (v0).
  let bx = layout?.box || full;
  if (mode === 'pair' && layout?.boxes?.length === 2) {
    // Avatar faces +Z (toward viewer when camera looks at front).
    // The avatar's right foot is -X in 3D space, which appears on the left in the viewer / photo.
    // The avatar's left foot is +X in 3D space, which appears on the right in the viewer / photo.
    bx = side < 0 ? layout.boxes[0] : layout.boxes[1];
  } else if (mode === 'pair') {
    bx = side < 0 ? { u0: 0, u1: 0.5, v0: 0, v1: 1, toeUp: true } : { u0: 0.5, u1: 1, v0: 0, v1: 1, toeUp: true };
  }
  bx = inset(bx);
  // along = 0 at heel -> along = 1 at toe.
  // With toeUp (standard for shoe photos), toe is at v1 (top) and heel is at v0 (bottom).
  // Pull UVs slightly inward near the rounded heel/toe tips so corners sample inside the shoe silhouette
  const tipPull = along > 0.82 ? ((along - 0.82) / 0.18) * 0.18 : (along < 0.18 ? ((0.18 - along) / 0.18) * 0.16 : 0);
  const acrossSafe = lerp(across, 0.5, tipPull);
  const toeUp = bx.toeUp !== false;
  const v = toeUp ? bx.v0 + along * (bx.v1 - bx.v0) : bx.v0 + (1 - along) * (bx.v1 - bx.v0);
  return [bx.u0 + acrossSafe * (bx.u1 - bx.u0), v];
}

function appendQuad(indices, a0, b0, c0, d0) {
  indices.push(a0, c0, b0, b0, c0, d0);
}

/**
 * Computes anatomical foot cross-section width & center at z along one foot.
 */
function footSliceMetrics(a, side, z, z0, z1, off) {
  const p = sampleProfile(a.profile, 'z', z);
  let endTaper = 1.0;
  if (z < a.heelZ) {
    const uHeel = Math.max(0, (z - z0) / Math.max(1e-4, a.heelZ - z0));
    endTaper = 0.35 + 0.65 * Math.pow(uHeel, 0.45);
  } else if (z > a.toeZ) {
    const uToe = Math.max(0, (z1 - z) / Math.max(1e-4, z1 - a.toeZ));
    endTaper = 0.30 + 0.70 * Math.pow(uToe, 0.42);
  }
  const cxR = (p.x0 + p.x1) / 2;
  const hw = ((p.x1 - p.x0) / 2 + off) * endTaper;
  return { p, endTaper, cx: side * cxR, hw };
}

/**
 * Builds a watertight contoured outsole/footbed from z0 to z1 for one foot.
 */
function buildFootbedGeometry(side, a, sole, z0, z1, off, frame, layout, verts, uvs, indices, suppressCenterInsole = false) {
  const yWelt = Math.min(-0.007, (a.soleBottomY || -0.0061) - 0.002);
  const yInsole = Math.max(yWelt + 0.003, -0.0015);
  const yOutsoleBottom = yWelt - sole;
  const nz = 48;
  const nRing = 24;
  const startIdx = verts.length / 3;
  const pBall = sampleProfile(a.profile, 'z', a.ballZ);
  const cxBall = side * ((pBall.x0 + pBall.x1) / 2);
  const zHeelAnchor = a.heelZ + 0.022;
  const zToeAnchor = a.toeZ - 0.024;
  const smoothSlice = (zPos) => {
    const p0 = sampleProfile(a.profile, 'z', zPos - 0.012);
    const p1 = sampleProfile(a.profile, 'z', zPos);
    const p2 = sampleProfile(a.profile, 'z', zPos + 0.012);
    return {
      cx: side * (((p0.x0 + p0.x1) + (p1.x0 + p1.x1) + (p2.x0 + p2.x1)) / 6),
      hw: ((p0.x1 - p0.x0) + (p1.x1 - p1.x0) + (p2.x1 - p2.x0)) / 6 + off,
    };
  };
  const heelAnchor = smoothSlice(zHeelAnchor);
  const toeAnchor = smoothSlice(zToeAnchor);

  for (let i = 0; i <= nz; i++) {
    // Cosine spacing concentrates slices at the heel and toe tips so circular arcs stay smooth.
    const t = 0.5 * (1 - Math.cos((i / nz) * Math.PI));
    const z = lerp(z0, z1, t);
    let cx;
    let baseHw;
    if (z < zHeelAnchor) {
      const u = Math.max(0, Math.min(1, (zHeelAnchor - z) / Math.max(1e-4, zHeelAnchor - z0)));
      const roundTaper = Math.sqrt(Math.max(0.0064, 1 - u * u * 0.9936));
      cx = heelAnchor.cx;
      baseHw = heelAnchor.hw * roundTaper;
    } else if (z > zToeAnchor) {
      const u = Math.max(0, Math.min(1, (z - zToeAnchor) / Math.max(1e-4, z1 - zToeAnchor)));
      const roundTaper = Math.sqrt(Math.max(0.0064, 1 - u * u * 0.9936));
      cx = lerp(toeAnchor.cx, cxBall, 0.25 * u);
      baseHw = toeAnchor.hw * roundTaper;
    } else {
      const s = smoothSlice(z);
      cx = s.cx;
      baseHw = s.hw;
    }
    const hwSole = baseHw + (z >= zHeelAnchor && z <= zToeAnchor ? 0.0025 : 0.0025 * (baseHw / Math.max(1e-4, z < zHeelAnchor ? heelAnchor.hw : toeAnchor.hw)));
    for (let j = 0; j < nRing; j++) {
      const ang = (j / nRing) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const x = cx + side * hwSole * Math.sign(ca) * Math.pow(Math.abs(ca), 0.78);
      const yMid = 0.5 * (yInsole + yOutsoleBottom);
      const yHalf = 0.5 * (yInsole - yOutsoleBottom);
      const y = yMid + yHalf * Math.sign(sa) * Math.pow(Math.abs(sa), 0.72);
      verts.push(x, y, z);
      let uvX = x;
      let uvZ = z;
      if (suppressCenterInsole && sa > -0.25) {
        const along = (z - frame.z0) / Math.max(1e-4, frame.z1 - frame.z0);
        if (along >= 0.32 && along <= 0.76) {
          uvZ = lerp(frame.z0, frame.z1, 0.84);
        }
      }
      uvs.push(...shoeUV(side, uvX, Math.max(0, y), uvZ, frame, layout));
    }
  }

  for (let i = 0; i < nz; i++) {
    for (let j = 0; j < nRing; j++) {
      const jn = (j + 1) % nRing;
      const a0 = startIdx + i * nRing + j;
      const b0 = startIdx + i * nRing + jn;
      const c0 = startIdx + (i + 1) * nRing + j;
      const d0 = startIdx + (i + 1) * nRing + jn;
      appendQuad(indices, a0, b0, c0, d0);
    }
  }

  [
    { sliceIdx: 0, zCap: z0, flip: false },
    { sliceIdx: nz, zCap: z1, flip: true },
  ].forEach(({ sliceIdx, zCap, flip }) => {
    const ringOffset = startIdx + sliceIdx * nRing;
    let sumX = 0;
    let sumY = 0;
    for (let j = 0; j < nRing; j++) {
      sumX += verts[(ringOffset + j) * 3];
      sumY += verts[(ringOffset + j) * 3 + 1];
    }
    const centerIdx = verts.length / 3;
    verts.push(sumX / nRing, sumY / nRing, zCap);
    uvs.push(...shoeUV(side, sumX / nRing, Math.max(0, sumY / nRing), zCap, frame, layout));
    for (let j = 0; j < nRing; j++) {
      const jn = (j + 1) % nRing;
      if (flip) indices.push(centerIdx, ringOffset + j, ringOffset + jn);
      else indices.push(centerIdx, ringOffset + jn, ringOffset + j);
    }
  });
}

/**
 * Builds a 3D contoured arch strap across the foot at zStart..zEnd, anchored to the footbed edges.
 */
function buildFootStrap(side, a, zStart, zEnd, off, thickness, frame, layout, verts, uvs, indices, vSweep = 0) {
  const nz = 4;
  const nArc = 16;
  const yBase = Math.min(-0.005, (a.soleBottomY || -0.0061));
  const startIdx = verts.length / 3;

  // Build closed tube-like arch band (outer arch + inner arch)
  const ring = nArc * 2;
  for (let i = 0; i <= nz; i++) {
    const zBase = lerp(zStart, zEnd, i / nz);
    const p = sampleProfile(a.profile, 'z', zBase);
    const cx = side * ((p.x0 + p.x1) / 2);
    const hwInner = (p.x1 - p.x0) / 2 + off;
    const hwOuter = hwInner + thickness;
    const archInner = Math.max(0.016, p.top + off);
    const archOuter = archInner + thickness;

    for (let j = 0; j < nArc; j++) {
      const phi = Math.PI * (j / (nArc - 1));
      const cphi = Math.cos(phi);
      const sphi = Math.sin(phi);
      const ex = Math.sign(cphi) * Math.pow(Math.abs(cphi), 0.78);
      const ey = Math.pow(sphi, 0.82);
      const x = cx + side * hwOuter * ex;
      const y = yBase + (archOuter - yBase) * ey;
      const z = zBase - vSweep * Math.abs(ex);
      const uvX = vSweep > 0 ? lerp(frame.x0, frame.x1, Math.max(0.22, Math.min(0.78, 0.5 + 0.28 * side * ex))) : x;
      const uvZ = vSweep > 0 ? lerp(frame.z0, frame.z1, 0.405) : z;
      verts.push(x, y, z);
      uvs.push(...shoeUV(side, uvX, Math.max(0, y), uvZ, frame, layout));
    }
    for (let j = nArc - 1; j >= 0; j--) {
      const phi = Math.PI * (j / (nArc - 1));
      const cphi = Math.cos(phi);
      const sphi = Math.sin(phi);
      const ex = Math.sign(cphi) * Math.pow(Math.abs(cphi), 0.78);
      const ey = Math.pow(sphi, 0.82);
      const x = cx + side * hwInner * ex;
      const y = yBase + (archInner - yBase) * ey;
      const z = zBase - vSweep * Math.abs(ex);
      const uvX = vSweep > 0 ? lerp(frame.x0, frame.x1, Math.max(0.22, Math.min(0.78, 0.5 + 0.28 * side * ex))) : x;
      const uvZ = vSweep > 0 ? lerp(frame.z0, frame.z1, 0.405) : z;
      verts.push(x, y, z);
      uvs.push(...shoeUV(side, uvX, Math.max(0, y), uvZ, frame, layout));
    }
  }

  for (let i = 0; i < nz; i++) {
    for (let j = 0; j < ring; j++) {
      const jn = (j + 1) % ring;
      appendQuad(
        indices,
        startIdx + i * ring + j,
        startIdx + i * ring + jn,
        startIdx + (i + 1) * ring + j,
        startIdx + (i + 1) * ring + jn
      );
    }
  }
  // Cap front & back edges of strap
  [0, nz].forEach((sliceIdx) => {
    const r0 = startIdx + sliceIdx * ring;
    for (let j = 0; j < nArc - 1; j++) {
      const o0 = r0 + j;
      const o1 = r0 + j + 1;
      const i1 = r0 + (ring - 1 - (j + 1));
      const i0 = r0 + (ring - 1 - j);
      if (sliceIdx === 0) appendQuad(indices, o0, i0, o1, i1);
      else appendQuad(indices, o0, o1, i0, i1);
    }
  });
}

/**
 * Builds a sleek 3D ankle strap ring around the lower ankle shaft plus a slim heel counter spine.
 */
function buildAnkleStrapAndHeelCounter(side, a, yAnkle, bandH, off, frame, layout, verts, uvs, indices) {
  const nTheta = 20;
  const sp = sampleProfile(a.shaft, 'y', yAnkle);
  const rxIn = sp.rx + off;
  const rzIn = sp.rz + off;
  const thick = 0.004;
  const y0 = yAnkle - bandH * 0.5;
  const y1 = yAnkle + bandH * 0.5;

  // 4-ring rectangular-section cuff around ankle (bottom-out, top-out, top-in, bottom-in)
  const rings = [
    { y: y0, rx: rxIn + thick, rz: rzIn + thick },
    { y: y1, rx: rxIn + thick, rz: rzIn + thick },
    { y: y1, rx: rxIn, rz: rzIn },
    { y: y0, rx: rxIn, rz: rzIn },
  ];
  const baseIdx = verts.length / 3;
  rings.forEach(({ y, rx, rz }) => {
    for (let j = 0; j <= nTheta; j++) {
      const th = -Math.PI + (j / nTheta) * Math.PI * 2;
      const x = side * sp.cx + rx * Math.sin(th);
      const z = sp.cz + rz * Math.cos(th);
      verts.push(x, y, z);
      uvs.push(...shoeUV(side, x, Math.max(0, y), z, frame, layout));
    }
  });
  const stride = nTheta + 1;
  for (let r = 0; r < 4; r++) {
    const rn = (r + 1) % 4;
    for (let j = 0; j < nTheta; j++) {
      appendQuad(
        indices,
        baseIdx + r * stride + j,
        baseIdx + r * stride + j + 1,
        baseIdx + rn * stride + j,
        baseIdx + rn * stride + j + 1
      );
    }
  }

  // Slim heel counter spine connecting heel footbed up to ankle strap
  const ny = 6;
  const nArc = 9;
  const pHeel = sampleProfile(a.profile, 'z', a.heelZ);
  const cxHeel = side * (pHeel.x0 + pHeel.x1) / 2;
  const hwHeel = (pHeel.x1 - pHeel.x0) / 2 + off + 0.003;
  const spineStart = verts.length / 3;
  for (let i = 0; i <= ny; i++) {
    const t = i / ny;
    const y = lerp(-0.004, yAnkle, t);
    const sTop = sampleProfile(a.shaft, 'y', Math.max(0.10, y));
    const cx = lerp(cxHeel, side * sTop.cx, t);
    const rx = lerp(hwHeel, sTop.rx + off + 0.003, t);
    const czBack = lerp(a.heelZ - 0.004, sTop.cz - (sTop.rz + off + 0.003), t);
    for (let j = 0; j < nArc; j++) {
      // Back arc around heel (-65 deg to +65 deg facing -Z)
      const ang = lerp(-1.1, 1.1, j / (nArc - 1));
      const x = cx + rx * Math.sin(ang);
      const z = czBack + 0.022 * (1 - Math.cos(ang));
      verts.push(x, y, z);
      uvs.push(...shoeUV(side, x, Math.max(0, y), z, frame, layout));
    }
  }
  for (let i = 0; i < ny; i++) {
    for (let j = 0; j < nArc - 1; j++) {
      appendQuad(
        indices,
        spineStart + i * nArc + j,
        spineStart + i * nArc + j + 1,
        spineStart + (i + 1) * nArc + j,
        spineStart + (i + 1) * nArc + j + 1
      );
    }
  }
}

/**
 * Builds a small raised leather keeper loop over a ring bar so the ring looks threaded through the strap.
 */
function buildKeeperLoop(side, a, off, zCenter, halfZ, halfW, liftH, uvStrapX, uvStrapZ, frame, layout, verts, uvs, indices) {
  const nz = 4;
  const nArc = 8;
  const startIdx = verts.length / 3;
  for (let i = 0; i <= nz; i++) {
    const z = lerp(zCenter - halfZ, zCenter + halfZ, i / nz);
    const p = sampleProfile(a.profile, 'z', z);
    const cx = side * ((p.x0 + p.x1) / 2);
    const yStrapTop = Math.max(0.013, p.top + off) + 0.0040;
    for (let j = 0; j < nArc; j++) {
      const phi = Math.PI * (j / (nArc - 1));
      const x = cx + halfW * Math.cos(phi);
      const y = yStrapTop + liftH * Math.sin(phi);
      verts.push(x, y, z);
      uvs.push(...shoeUV(side, uvStrapX, Math.max(0, y), uvStrapZ, frame, layout));
    }
  }
  for (let i = 0; i < nz; i++) {
    for (let j = 0; j < nArc - 1; j++) {
      appendQuad(indices, startIdx + i * nArc + j, startIdx + i * nArc + j + 1, startIdx + (i + 1) * nArc + j, startIdx + (i + 1) * nArc + j + 1);
    }
  }
}

/**
 * Builds a sleek 3D T-strap / thong continuous center leather strap from toe-post to vamp,
 * leather keeper loops for threading the rings, and arched V-strap wings.
 */
function buildTStrap(side, a, off, frame, layout, verts, uvs, indices, hasRingHardware = false) {
  const zToePost = a.toeZ - 0.036;
  const zVamp = a.ankleZ + 0.048;
  const zUpperRing = zVamp + 0.025;
  const zLowerRing = zVamp + 0.058;
  const nz = 16;
  const nW = 5;
  const thick = 0.0042;
  const uvStrapZ = lerp(frame.z0, frame.z1, 0.40);
  const uvStrapX = lerp(frame.x0, frame.x1, 0.50);
  const startIdx = verts.length / 3;

  // Center leather strap from toe post up to the V-strap
  for (let i = 0; i <= nz; i++) {
    const t = i / nz;
    const z = lerp(zToePost, zVamp, t);
    const p = sampleProfile(a.profile, 'z', z);
    const cx = side * ((p.x0 + p.x1) / 2);
    const halfW = hasRingHardware ? lerp(0.0045, 0.0135, smoothstep(0.18, 0.42, t)) : 0.0058;
    const yTop = (i === 0 ? 0.004 : Math.max(0.013, p.top + off)) + thick;
    const yBot = i === 0 ? -0.003 : Math.max(0.009, p.top + off);
    const ringPts = [];
    for (let j = 0; j < nW; j++) {
      const u = (j / (nW - 1)) * 2 - 1;
      ringPts.push([cx + u * halfW, yTop]);
    }
    for (let j = nW - 1; j >= 0; j--) {
      const u = (j / (nW - 1)) * 2 - 1;
      ringPts.push([cx + u * halfW, yBot]);
    }
    ringPts.forEach(([x, y]) => {
      verts.push(x, y, z);
      if (hasRingHardware) {
        uvs.push(...shoeUV(side, uvStrapX, Math.max(0, y), uvStrapZ, frame, layout));
      } else {
        uvs.push(...shoeUV(side, x, Math.max(0, y), z, frame, layout));
      }
    });
  }
  const ring = nW * 2;
  for (let i = 0; i < nz; i++) {
    for (let j = 0; j < ring; j++) {
      const jn = (j + 1) % ring;
      appendQuad(indices, startIdx + i * ring + j, startIdx + i * ring + jn, startIdx + (i + 1) * ring + j, startIdx + (i + 1) * ring + jn);
    }
  }

  if (hasRingHardware) {
    // Leather keeper loops threading the top of the upper ring and bottom of the lower ring
    buildKeeperLoop(side, a, off, zUpperRing - 0.010, 0.0055, 0.0070, 0.0068, uvStrapX, uvStrapZ, frame, layout, verts, uvs, indices);
    buildKeeperLoop(side, a, off, zLowerRing + 0.0155, 0.0050, 0.0068, 0.0068, uvStrapX, uvStrapZ, frame, layout, verts, uvs, indices);
  }

  // Arched V/T-bar wings across the instep
  buildFootStrap(side, a, zVamp - 0.012, zVamp + 0.016, off * 0.55, 0.0045, frame, layout, verts, uvs, indices, 0.006);
}

/**
 * Builds a sleek closed heel cup wrapping around the back of the heel up to ~0.048m.
 */
function buildHeelCup(side, a, off, frame, layout, verts, uvs, indices) {
  const z0 = a.heelZ - 0.010;
  const zCupEnd = a.heelZ + 0.058;
  const nz = 10;
  const nArc = 16;
  const yWelt = Math.min(-0.006, (a.soleBottomY || -0.0061) - 0.002);
  const startIdx = verts.length / 3;

  for (let i = 0; i <= nz; i++) {
    const t = i / nz;
    const z = lerp(z0, zCupEnd, t);
    const { endTaper, cx, hw } = footSliceMetrics(a, side, z, z0, a.toeZ + 0.010, off);
    const rimH = lerp(0.052, 0.020, Math.pow(t, 1.4)) * endTaper;
    for (let j = 0; j < nArc; j++) {
      const phi = Math.PI * (j / (nArc - 1));
      const cphi = Math.cos(phi);
      const sphi = Math.sin(phi);
      const x = cx + side * hw * Math.sign(cphi) * Math.pow(Math.abs(cphi), 0.78);
      const y = lerp(yWelt, Math.max(0.016, rimH), Math.pow(sphi, 0.55));
      verts.push(x, y, z);
      uvs.push(...shoeUV(side, x, Math.max(0, y), z, frame, layout));
    }
  }
  for (let i = 0; i < nz; i++) {
    for (let j = 0; j < nArc - 1; j++) {
      appendQuad(indices, startIdx + i * nArc + j, startIdx + i * nArc + j + 1, startIdx + (i + 1) * nArc + j, startIdx + (i + 1) * nArc + j + 1);
    }
  }
}

/**
 * Builds an open-toe, open-instep sandal matching the actual sandal style
 * (T-strap/thong with optional heel cup, heeled ankle-strap, or slide).
 */
function buildSandalGeometry(side, a, s, off, frame, layout, verts, uvs, indices) {
  const sole = Math.max(0.010, s.soleThickness || 0.012);
  const z0 = a.heelZ - 0.008;
  const z1 = a.toeZ + 0.008;
  const style = layout?.sandalStyle || s.sandalStyle || (s.heelHeight >= 0.035 ? 'ankle_strap' : 'slide');
  const hasRingHardware = Boolean(s.hasRingHardware || layout?.hasRingHardware);
  buildFootbedGeometry(side, a, sole, z0, z1, off * 0.65, frame, layout, verts, uvs, indices, hasRingHardware);
  const hasHeelCup = Boolean(layout?.hasHeelCup);

  if (style === 'tstrap') {
    buildTStrap(side, a, off, frame, layout, verts, uvs, indices, hasRingHardware);
    if (hasHeelCup) {
      buildHeelCup(side, a, off, frame, layout, verts, uvs, indices);
    }
    if (layout?.hasAnkleStrap || s.hasAnkleStrap || (!s.isFlipFlop && !hasHeelCup) || s.heelHeight >= 0.035) {
      buildAnkleStrapAndHeelCounter(side, a, 0.095, 0.016, off * 0.45, frame, layout, verts, uvs, indices);
    }
    return;
  }

  // Forefoot strap across the ball of the foot (leaves toes open and visible)
  buildFootStrap(side, a, a.ballZ - 0.004, a.ballZ + 0.024, off * 0.55, 0.0045, frame, layout, verts, uvs, indices);

  if (style === 'ankle_strap' || s.heelHeight >= 0.035) {
    // Heeled sandal: delicate ankle strap + slim heel counter
    buildAnkleStrapAndHeelCounter(side, a, 0.095, 0.016, off * 0.45, frame, layout, verts, uvs, indices);
  } else {
    // Flat slide sandal: second midfoot/instep strap
    buildFootStrap(side, a, a.ankleZ + 0.055, a.ankleZ + 0.088, off * 0.55, 0.0045, frame, layout, verts, uvs, indices);
  }
}

/**
 * Builds a low-cut closed-toe/closed-heel shoe (pumps, heels, ballet flats, loafers)
 * with an open instep/throat so the top of the foot and ankle remain visible.
 */
function buildLowCutShoeGeometry(side, a, s, off, frame, layout, verts, uvs, indices) {
  const sole = Math.max(0.010, s.soleThickness || 0.014);
  const z0 = a.heelZ - 0.010;
  const z1 = a.toeZ + 0.012;
  buildFootbedGeometry(side, a, sole, z0, z1, off, frame, layout, verts, uvs, indices);

  const isLoafer = s.kind === 'loafer';
  const yWelt = Math.min(-0.006, (a.soleBottomY || -0.0061) - 0.002);
  const nz = 32;
  const nArc = 20;
  const startIdx = verts.length / 3;
  const zToeVamp = isLoafer ? a.ballZ - 0.055 : a.ballZ - 0.018;
  const zHeelCup = a.heelZ + 0.048;

  for (let i = 0; i <= nz; i++) {
    const z = lerp(z0, z1, i / nz);
    const { p, endTaper, cx, hw } = footSliceMetrics(a, side, z, z0, z1, off);
    const footTop = p.top + off;
    const toePuff = smoothstep(a.ballZ, a.toeZ, z) * 0.008 * endTaper;
    const closedTop = Math.max(0.020, (footTop + toePuff) * endTaper);

    // Throat opening: full upper over toe box [zToeVamp..z1] and heel cup [z0..zHeelCup],
    // dipping down to low side quarters in between so the instep stays open!
    const inToe = smoothstep(zToeVamp - 0.018, zToeVamp + 0.012, z);
    const inHeel = 1 - smoothstep(zHeelCup - 0.012, zHeelCup + 0.018, z);
    const upperCover = Math.max(inToe, inHeel);
    const sideWallTop = Math.min(closedTop, 0.030);

    for (let j = 0; j < nArc; j++) {
      const phi = Math.PI * (j / (nArc - 1));
      const cphi = Math.cos(phi);
      const sphi = Math.sin(phi);
      const ex = Math.sign(cphi) * Math.pow(Math.abs(cphi), 0.78);
      const ey = Math.pow(sphi, 0.82);

      // In the open throat zone (upperCover < 1), pull the dorsal crest down to sideWallTop
      const crestFactor = Math.pow(sphi, 2.2);
      const archRoof = lerp(sideWallTop, closedTop, Math.max(upperCover, 1 - crestFactor));
      const x = cx + side * hw * ex;
      const y = yWelt + (archRoof - yWelt) * ey;
      verts.push(x, y, z);
      uvs.push(...shoeUV(side, x, Math.max(0, y), z, frame, layout));
    }
  }

  for (let i = 0; i < nz; i++) {
    for (let j = 0; j < nArc - 1; j++) {
      appendQuad(
        indices,
        startIdx + i * nArc + j,
        startIdx + i * nArc + j + 1,
        startIdx + (i + 1) * nArc + j,
        startIdx + (i + 1) * nArc + j + 1
      );
    }
  }
}

/**
 * Builds a high-detail, watertight closed shoe shell (sneakers, ankle boots, tall boots)
 * wrapped around both feet in base foot coordinates, plus an optional boot shaft.
 */
export function createFittedFootwearGeometry({ isMale = false, spec, layout } = {}) {
  const a = getFootAnatomy(isMale);
  const s = spec || resolveFootwearSpec(null);
  const isSneaker = s.kind === 'sneaker';
  const off = isSneaker ? 0.0055 : (s.kind === 'boot' || s.kind === 'ankle_boot' ? 0.010 : 0.0065);
  const sole = Math.max(0.010, s.soleThickness || 0.016);
  const yWelt = Math.min(-0.007, (a.soleBottomY || -0.0061) - 0.002);
  const yOutsoleBottom = yWelt - sole;
  const z0 = a.heelZ - (isSneaker ? 0.010 : 0.014);
  const z1 = a.toeZ + (isSneaker ? 0.012 : 0.016);
  const nz = 36;
  const nArch = 24;
  const nSole = 10;
  const ring = nArch + nSole;

  const verts = [];
  const uvs = [];
  const indices = [];

  [-1, 1].forEach((side) => {
    const minX = Math.min(...a.profile.map((q) => q.x0)) - off;
    const maxX = Math.max(...a.profile.map((q) => q.x1)) + off;
    const frame = {
      x0: side > 0 ? minX : -maxX,
      x1: side > 0 ? maxX : -minX,
      z0,
      z1,
      yTop: Math.max(s.collar, 0.135),
    };

    if (s.kind === 'sandal') {
      buildSandalGeometry(side, a, s, off, frame, layout, verts, uvs, indices);
      return;
    }

    if (s.kind === 'heel' || s.kind === 'flat' || s.kind === 'loafer') {
      buildLowCutShoeGeometry(side, a, s, off, frame, layout, verts, uvs, indices);
      return;
    }

    const startIdx = verts.length / 3;
    const zHeelAnchor = a.heelZ + 0.020;
    const zToeAnchor = a.toeZ - 0.024;
    const pHeelAnchor = sampleProfile(a.profile, 'z', zHeelAnchor);
    const pToeAnchor = sampleProfile(a.profile, 'z', zToeAnchor);
    const pBall = sampleProfile(a.profile, 'z', a.ballZ);
    const cxBall = side * ((pBall.x0 + pBall.x1) / 2);
    const nzClosed = 44;

    for (let i = 0; i <= nzClosed; i++) {
      const t = 0.5 * (1 - Math.cos((i / nzClosed) * Math.PI));
      const z = lerp(z0, z1, t);
      const p = sampleProfile(a.profile, 'z', z);

      let endTaper = 1.0;
      let cxR = (p.x0 + p.x1) / 2;
      let baseHalfW = (p.x1 - p.x0) / 2 + off;
      if (z < zHeelAnchor) {
        const u = Math.max(0, Math.min(1, (zHeelAnchor - z) / Math.max(1e-4, zHeelAnchor - z0)));
        endTaper = Math.sqrt(Math.max(0.0064, 1 - u * u * 0.9936));
        cxR = (pHeelAnchor.x0 + pHeelAnchor.x1) / 2;
        baseHalfW = (pHeelAnchor.x1 - pHeelAnchor.x0) / 2 + off;
      } else if (z > zToeAnchor) {
        const u = Math.max(0, Math.min(1, (z - zToeAnchor) / Math.max(1e-4, z1 - zToeAnchor)));
        endTaper = Math.sqrt(Math.max(0.0064, 1 - u * u * 0.9936));
        cxR = lerp((pToeAnchor.x0 + pToeAnchor.x1) / 2, Math.abs(cxBall), 0.25 * u);
        baseHalfW = (pToeAnchor.x1 - pToeAnchor.x0) / 2 + off;
      }

      const hw = baseHalfW * endTaper;
      const cx = side * cxR;

      // Full foot coverage: upper roof ALWAYS clears p.top + off across the entire foot!
      // Plus sculpted toe box puff at the front and tongue / collar contour at the ankle.
      const footTop = p.top + off;
      const toeBoxPuff = smoothstep(a.ballZ, a.toeZ, z) * (isSneaker ? 0.007 : 0.012) * Math.max(0.35, endTaper);
      const tongueZone = smoothstep(a.ankleZ, a.ankleZ + 0.04, z) * (1 - smoothstep(a.ballZ - 0.04, a.ballZ + 0.01, z));
      const tongueBoost = s.hasTongue ? tongueZone * (isSneaker ? 0.010 : 0.014) : 0;
      const collarBoost = z <= a.ankleZ + 0.05 ? Math.max(0, s.collar - footTop) * (isSneaker ? 0.22 : 0.35) : 0;
      const archTop = Math.max(0.022, (footTop + toeBoxPuff + tongueBoost + collarBoost) * Math.max(0.45, endTaper));

      // Subtle tread ripples along outsole bottom for realism
      const treadRipple = Math.sin(t * Math.PI * 14) * 0.0012;
      const weltFlare = (isSneaker ? 0.003 : 0.0045) * endTaper;

      // Natural sneaker cross-section powers: smooth athletic contour (0.92 / 0.88)
      // vs boxy work boot / cast (0.62 / 0.68)
      const pX = isSneaker ? 0.92 : 0.68;
      const pY = isSneaker ? 0.88 : 0.72;

      for (let j = 0; j < ring; j++) {
        let x;
        let y;
        if (j < nArch) {
          // Upper arch from inner welt edge (phi=0), over dorsal crest (phi=PI/2), to outer welt edge (phi=PI)
          const phi = Math.PI * (j / (nArch - 1));
          const cphi = Math.cos(phi);
          const sphi = Math.sin(phi);
          // Smooth curved shoe last cross-section so sneakers look athletic and sleek
          const ex = Math.sign(cphi) * Math.pow(Math.abs(cphi), pX);
          const ey = Math.pow(sphi, pY);
          // Tongue crest ridge along center dorsal line (sphi near 1)
          const centerCrest = s.hasTongue ? Math.pow(sphi, 4) * tongueBoost * 0.6 : 0;
          x = cx + side * hw * ex;
          y = yWelt + (archTop - yWelt) * ey + centerCrest;
        } else {
          // Sculpted Welt + Outsole underside (outer welt -> outer sole bottom -> inner sole bottom -> inner welt)
          const k = (j - nArch) / (nSole - 1); // 0 .. 1
          const hwSole = hw + weltFlare;
          if (k <= 0.15) {
            // Outer welt lip descending to sole bottom
            const uSide = k / 0.15;
            x = cx - side * hwSole;
            y = lerp(yWelt, yOutsoleBottom + treadRipple, uSide);
          } else if (k >= 0.85) {
            // Inner sole bottom ascending to inner welt lip
            const uSide = (k - 0.85) / 0.15;
            x = cx + side * hwSole;
            y = lerp(yOutsoleBottom + treadRipple, yWelt, uSide);
          } else {
            // Flat contoured outsole bottom face
            const uBottom = (k - 0.15) / 0.70;
            x = cx + side * hwSole * lerp(-1, 1, uBottom);
            y = yOutsoleBottom + treadRipple;
          }
        }
        verts.push(x, y, z);
        uvs.push(...shoeUV(side, x, Math.max(0, y), z, frame, layout));
      }
    }

    for (let i = 0; i < nzClosed; i++) {
      for (let j = 0; j < ring; j++) {
        const jn = (j + 1) % ring;
        const a0 = startIdx + i * ring + j;
        const b0 = startIdx + i * ring + jn;
        const c0 = startIdx + (i + 1) * ring + j;
        const d0 = startIdx + (i + 1) * ring + jn;
        indices.push(a0, c0, b0, b0, c0, d0);
      }
    }

    // Watertight Heel Cap (i = 0) and Toe Box Cap (i = nzClosed)
    [
      { sliceIdx: 0, zCap: z0, flip: false },
      { sliceIdx: nzClosed, zCap: z1, flip: true },
    ].forEach(({ sliceIdx, zCap, flip }) => {
      const ringOffset = startIdx + sliceIdx * ring;
      let sumX = 0;
      let sumY = 0;
      for (let j = 0; j < ring; j++) {
        sumX += verts[(ringOffset + j) * 3];
        sumY += verts[(ringOffset + j) * 3 + 1];
      }
      const centerIdx = verts.length / 3;
      const cxCap = sumX / ring;
      const cyCap = sumY / ring;
      verts.push(cxCap, cyCap, zCap);
      uvs.push(...shoeUV(side, cxCap, Math.max(0, cyCap), zCap, frame, layout));

      for (let j = 0; j < ring; j++) {
        const jn = (j + 1) % ring;
        const v0 = ringOffset + j;
        const v1 = ringOffset + jn;
        if (flip) {
          indices.push(centerIdx, v0, v1);
        } else {
          indices.push(centerIdx, v1, v0);
        }
      }
    });

    // Boot / Ankle-Boot / High-Top Shaft: sleek sculpted cuff following the lower leg up to the collar height
    if (s.kind === 'boot' || s.kind === 'ankle_boot') {
      const shaftStart = verts.length / 3;
      const ny = 14;
      const nTheta = 22;
      const yStart = 0.058;
      const yEnd = s.collar;
      // Sleek ankle-hugging elastic gusset for ankle/Chelsea boots so trousers drape cleanly over the shaft without z-fighting
      const shaftOff = s.kind === 'ankle_boot' ? 0.0015 : off * 1.15;
      const fullBox = { u0: 0, u1: 1, v0: 0, v1: 1 };
      const rawShaftBox = layout?.mode === 'pair' && layout?.boxes?.length === 2
        ? (side < 0 ? layout.boxes[0] : layout.boxes[1])
        : (layout?.mode === 'pair'
          ? (side < 0 ? { u0: 0, u1: 0.5, v0: 0, v1: 1 } : { u0: 0.5, u1: 1, v0: 0, v1: 1 })
          : (layout?.box || fullBox));
      const uMid = (rawShaftBox.u0 + rawShaftBox.u1) * 0.5;
      const uSpan = (rawShaftBox.u1 - rawShaftBox.u0) * 0.22;
      const vLo = rawShaftBox.v0 + (rawShaftBox.v1 - rawShaftBox.v0) * 0.28;
      const vHi = rawShaftBox.v0 + (rawShaftBox.v1 - rawShaftBox.v0) * 0.62;
      for (let i = 0; i <= ny; i++) {
        const vShaft = i / ny;
        const y = lerp(yStart, yEnd, vShaft);
        const sp = sampleProfile(a.shaft, 'y', y);
        // Padded top collar lip on the final 2 rings
        const collarLip = vShaft > 0.85 ? 0.0025 * ((vShaft - 0.85) / 0.15) : 0;
        for (let j = 0; j <= nTheta; j++) {
          const th = -Math.PI + (j / nTheta) * Math.PI * 2;
          const x = side * sp.cx + (sp.rx + shaftOff + collarLip) * Math.sin(th);
          const z = sp.cz + (sp.rz + shaftOff + collarLip) * Math.cos(th);
          verts.push(x, y, z);
          if (layout?.mode === 'side') {
            uvs.push(
              Math.max(0.05, Math.min(0.95, uMid + Math.sin(th) * uSpan)),
              Math.min(0.95, Math.max(0.08, vLo + vShaft * (vHi - vLo)))
            );
          } else {
            uvs.push(
              Math.max(0.05, Math.min(0.95, uMid + Math.sin(th) * uSpan)),
              Math.min(0.95, Math.max(0.08, lerp(vLo, vHi, vShaft)))
            );
          }
        }
      }
      for (let i = 0; i < ny; i++) {
        for (let j = 0; j < nTheta; j++) {
          const a0 = shaftStart + i * (nTheta + 1) + j;
          const b0 = a0 + 1;
          const c0 = a0 + (nTheta + 1);
          const d0 = c0 + 1;
          indices.push(a0, c0, b0, b0, c0, d0);
        }
      }
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted heel pillars (slender curved stilettos, rounded block heels, or
 * contoured arch-hugging wedges) for heeled footwear in the posed, lifted local frame.
 * Returns null for flat footwear without heel elevation.
 */
export function createHeelGeometry({ isMale = false, spec, pose } = {}) {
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
