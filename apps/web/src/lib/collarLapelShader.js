import { hasUnicodeTerm } from './unicodeMatch';

/**
 * Garment collar/lapel modes supported by the GPU `onBeforeCompile` pass.
 */
export const COLLAR_LAPEL_KINDS = Object.freeze({
  NONE: 0,
  SHIRT: 1,
  OUTERWEAR_LAPEL: 2,
});

export const COLLAR_LAPEL_CACHE_KEY = 'dressapp-collar-lapel-v2';

const RE_BLAZER_OUTER = /\b(blazer|suit\s*jacket|sport\s*coat|tuxedo)\b|בלייזר|מקטורן/i;
const RE_JACKET_OUTER = /\b(jacket|coat|trench|cardigan|overcoat|peacoat|parka|bomber|denim\s*jacket|leather\s*jacket|moto)\b|ז'קט|ג'קט|מעיל|קרדיגן/i;
const RE_NON_COLLARED_TOP = /\b(?:t-?shirts?|tshirt|tees?|crew[-\s]?neck|round[-\s]?neck|v[-\s]?neck|scoop|square|halter|strapless|sweetheart|boat[-\s]?neck|mock[-\s]?neck|turtleneck|sweatshirts?|hoodies?|pullovers?|sweaters?|tank|camisole)\b|טי\s*שירט|חולצת\s*טי|טישירט|טריקו|צווארון\s*(?:עגול|וי|v|גולף|גבוה|סירה|מרובע|קולר)|סווטשירט|קפוצ['’׳]?ון|סוודר|גופי(?:ה|יה)/i;
const RE_COLLARED_SHIRT = /\b(?:dress\s*shirt|oxford|button[-\s]?(?:down|up)|collared|polo|flannel|chambray|linen\s*shirt|denim\s*shirt|chemise|camisa|hemd)\b|מכופתרת|חולצת\s*כפתורים|חולצה\s*אלגנטית|צווארון\s*(?:מכופתר|פולו|כפתורים|מחויט|חולצה|קלאסי|פתוח|סיני)|פולו/i;

/**
 * Resolves the GPU collar/lapel fold & contour morph configuration for a garment material.
 */
export function resolveCollarLapelShaderConfig({
  rawSlot = 'top',
  garmentText = '',
  isTailoredBlazer = null,
  isBlazerOrJacket = null,
  isHooded = false,
  hoodMode = 'off',
  isCollaredShirt = null,
  collarOpen = true,
  collarPreset = null,
} = {}) {
  const slot = String(rawSlot || 'top').trim().toLowerCase();
  const txt = String(garmentText || '');
  const hoodActive = Boolean(isHooded) && hoodMode === 'on';
  const resolvedTailoredBlazer =
    typeof isTailoredBlazer === 'boolean'
      ? isTailoredBlazer
      : slot === 'outerwear' && hasUnicodeTerm(txt, RE_BLAZER_OUTER);
  const resolvedJacketOuter =
    typeof isBlazerOrJacket === 'boolean'
      ? isBlazerOrJacket
      : slot === 'outerwear' && (resolvedTailoredBlazer || hasUnicodeTerm(txt, RE_JACKET_OUTER));

  if (slot === 'outerwear' && !hoodActive && (resolvedTailoredBlazer || resolvedJacketOuter)) {
    const isDenim = /\b(?:denim|jean)\b|ג'ינס|דנים/i.test(txt);
    return {
      kind: COLLAR_LAPEL_KINDS.OUTERWEAR_LAPEL,
      isOpen: 1,
      lapelRoll: resolvedTailoredBlazer ? 0.0068 : 0.0054,
      collarSpread: resolvedTailoredBlazer ? 0.0028 : 0.0020,
      contourMorph: 1.0,
      creaseAO: resolvedTailoredBlazer ? 0.26 : 0.20,
      edgeBevel: resolvedTailoredBlazer ? 0.20 : 0.16,
      clothGrain: resolvedTailoredBlazer ? 0.048 : 0.040,
      weaveFreq: isDenim ? 160.0 : (resolvedTailoredBlazer ? 145.0 : 175.0),
      weaveTwill: (resolvedTailoredBlazer || isDenim) ? 1.0 : 0.0,
    };
  }

  const resolvedCollared =
    typeof isCollaredShirt === 'boolean'
      ? isCollaredShirt
      : ['top', 'dress'].includes(slot) &&
        !hasUnicodeTerm(txt, RE_NON_COLLARED_TOP) &&
        hasUnicodeTerm(txt, RE_COLLARED_SHIRT);

  if (resolvedCollared) {
    const isPolo = collarPreset === 'polo_knit' || /\b(?:polo|golf\s*shirt|rugby\s*shirt|pique|henley)\b|פולו/i.test(txt);
    const openFlag = collarOpen ? 1 : 0;
    return {
      kind: COLLAR_LAPEL_KINDS.SHIRT,
      isOpen: openFlag,
      lapelRoll: isPolo ? 0.0036 : 0.0044,
      collarSpread: openFlag ? 0.0024 : -0.0008,
      contourMorph: 1.0,
      creaseAO: isPolo ? 0.16 : 0.19,
      edgeBevel: isPolo ? 0.12 : 0.16,
      clothGrain: isPolo ? 0.036 : 0.032,
      weaveFreq: isPolo ? 165.0 : 210.0,
      weaveTwill: 0.0,
    };
  }

  return {
    kind: COLLAR_LAPEL_KINDS.NONE,
    isOpen: 0,
    lapelRoll: 0,
    collarSpread: 0,
    contourMorph: 0,
    creaseAO: 0,
    edgeBevel: 0,
    clothGrain: 0,
    weaveFreq: 190.0,
    weaveTwill: 0.0,
  };
}

/**
 * Creates persistent uniform objects for `MeshStandardMaterial.onBeforeCompile`.
 */
export function createCollarLapelUniforms(config = {}) {
  return {
    uCollarKind: { value: Number(config.kind) || 0 },
    uIsOpen: { value: Number(config.isOpen) || 0 },
    uLapelRoll: { value: Number(config.lapelRoll) || 0 },
    uCollarSpread: { value: Number(config.collarSpread) || 0 },
    uContourMorph: { value: Number.isFinite(config.contourMorph) ? config.contourMorph : 1.0 },
    uCreaseAO: { value: Number(config.creaseAO) || 0 },
    uEdgeBevel: { value: Number(config.edgeBevel) || 0 },
    uClothGrain: { value: Number(config.clothGrain) || 0 },
    uWeaveFreq: { value: Number(config.weaveFreq) || 190.0 },
    uWeaveTwill: { value: Number(config.weaveTwill) || 0.0 },
  };
}

/**
 * Updates bound shader uniforms in-place without forcing a WebGL shader recompile.
 */
export function updateCollarLapelUniforms(material, config = {}) {
  const u = material?.userData?.collarLapelUniforms;
  if (!u) return false;
  u.uCollarKind.value = Number(config.kind) || 0;
  u.uIsOpen.value = Number(config.isOpen) || 0;
  u.uLapelRoll.value = Number(config.lapelRoll) || 0;
  u.uCollarSpread.value = Number(config.collarSpread) || 0;
  u.uContourMorph.value = Number.isFinite(config.contourMorph) ? config.contourMorph : 1.0;
  u.uCreaseAO.value = Number(config.creaseAO) || 0;
  u.uEdgeBevel.value = Number(config.edgeBevel) || 0;
  u.uClothGrain.value = Number(config.clothGrain) || 0;
  if (u.uWeaveFreq) u.uWeaveFreq.value = Number(config.weaveFreq) || 190.0;
  if (u.uWeaveTwill) u.uWeaveTwill.value = Number(config.weaveTwill) || 0.0;
  return true;
}

const VERT_COMMON_DECL = /* glsl */ `
attribute vec4 aLapelProfile;
attribute vec2 aClothArc;
uniform float uCollarKind;
uniform float uIsOpen;
uniform float uLapelRoll;
uniform float uCollarSpread;
uniform float uContourMorph;
varying vec4 vLapelProfile;
varying vec3 vLapelViewNormal;
varying vec2 vClothMetres;
`;

const VERT_BEGIN_NORMAL = /* glsl */ `
if (aLapelProfile.x > 0.20 && uCollarKind > 0.5 && uContourMorph > 0.001) {
  float clFoldT = clamp(aLapelProfile.y, 0.0, 1.0);
  float clSlope = cos(clFoldT * 3.14159265) * uContourMorph;
  if (aLapelProfile.x > 0.65) {
    vec3 clRollDir = normalize(vec3(
      aLapelProfile.w * (uCollarKind < 1.5 ? 0.36 : 0.86),
      uCollarKind < 1.5 ? -0.92 : -0.46,
      0.08
    ));
    float clTiltWeight = (uCollarKind < 1.5) ? mix(0.45, 1.0, clamp(aLapelProfile.z, 0.0, 1.0)) : clamp(aLapelProfile.z, 0.0, 1.0);
    float clTilt = (uCollarKind < 1.5 ? 0.20 : 0.28) * clSlope * clTiltWeight;
    objectNormal = normalize(objectNormal + clRollDir * clTilt);
  } else if (aLapelProfile.x > 0.32 && aLapelProfile.x < 0.58) {
    objectNormal = normalize(objectNormal + vec3(0.0, 0.08 * clSlope, 0.0));
  }
}
`;

const VERT_BEGIN_VERTEX = /* glsl */ `
vLapelProfile = aLapelProfile;
vClothMetres = (dot(aClothArc, aClothArc) > 1e-8) ? aClothArc : uv * vec2(0.86, 0.72);
if (aLapelProfile.x > 0.20 && uCollarKind > 0.5 && uContourMorph > 0.001) {
  float clKind = aLapelProfile.x;
  float clFoldT = clamp(aLapelProfile.y, 0.0, 1.0);
  float clTipW = clamp(aLapelProfile.z, 0.0, 1.0);
  float clSide = aLapelProfile.w;
  float clArch = sin(clFoldT * 3.14159265);
  if (uCollarKind < 1.5) {
    // Collared Shirt / Polo: exact seam-matched stand-to-wing transition (stand=1.0 === wing=0.0 crease)
    if (clKind > 0.70) {
      float creaseSpread = 0.35 + 0.65 * clFoldT;
      float clSpread = uCollarSpread * creaseSpread * clTipW * uContourMorph;
      float clOpenSpring = mix(-0.0007, 0.0015, uIsOpen) * creaseSpread * clTipW * uContourMorph;
      float clCamber = clArch * uLapelRoll * uContourMorph;
      transformed += objectNormal * (clCamber + clOpenSpring);
      transformed.x += clSide * clSpread * 0.75;
      transformed.y -= clFoldT * clTipW * (uIsOpen * 0.0012) * uContourMorph;
    } else if (clKind > 0.32) {
      float clStandBlend = 0.35 * clFoldT;
      float clSpread = uCollarSpread * clStandBlend * clTipW * uContourMorph;
      float clOpenSpring = mix(-0.0007, 0.0015, uIsOpen) * clStandBlend * clTipW * uContourMorph;
      transformed += objectNormal * clOpenSpring;
      transformed.x += clSide * clSpread * 0.75;
    } else {
      transformed.x += clSide * uCollarSpread * clFoldT * clTipW * 0.40 * uContourMorph;
    }
  } else {
    // Blazers & Tailored Jackets: tangent-angle arc-preserving lapel loft + rolled back/side collar crest
    if (clKind > 0.65) {
      float clAlpha = clamp(clArch * 0.88, -1.35, 1.35);
      float clEdgeCurl = smoothstep(0.76, 1.0, clFoldT) * -0.22;
      float clLoft = (sin(clAlpha) + clEdgeCurl) * uLapelRoll * clTipW * uContourMorph;
      vec3 clLoftDir = normalize(vec3(clSide * 0.24, 0.08, 0.96));
      transformed += clLoftDir * clLoft;
      transformed.x += clSide * uCollarSpread * clFoldT * clTipW * 0.42 * uContourMorph;
    } else if (clKind > 0.32) {
      float clNeckRoll = clArch * (uLapelRoll * 0.52) * clTipW * uContourMorph;
      transformed.y += clFoldT * (uLapelRoll * 0.45) * clTipW * uContourMorph;
      transformed += objectNormal * clNeckRoll;
    }
  }
}
`;

const VERT_END_VARYING = /* glsl */ `
vLapelViewNormal = normalize( normalMatrix * objectNormal );
`;

const FRAG_COMMON_DECL = /* glsl */ `
uniform float uCollarKind;
uniform float uIsOpen;
uniform float uCreaseAO;
uniform float uEdgeBevel;
uniform float uClothGrain;
uniform float uWeaveFreq;
uniform float uWeaveTwill;
uniform float uContourMorph;
varying vec4 vLapelProfile;
varying vec3 vLapelViewNormal;
varying vec2 vClothMetres;
`;

const FRAG_NORMAL_PERTURB = /* glsl */ `
if (uContourMorph > 0.001) {
  vec3 clN = normalize( normal );
  if (vLapelProfile.x > 0.20 && uCollarKind > 0.5) {
    float clFragT = clamp(vLapelProfile.y, 0.0, 1.0);
    float clTipMask = clamp(vLapelProfile.z, 0.0, 1.0);
    float clViewBlend = smoothstep(0.25, 0.70, vLapelProfile.x) * clTipMask * 0.24 * uContourMorph;
    clN = normalize( mix( clN, vLapelViewNormal, clViewBlend ) );
    if (vLapelProfile.x > 0.55) {
      float clLapelRamp = smoothstep(0.55, 0.80, vLapelProfile.x) * clTipMask;
      float clCurvSlope = cos(clFragT * 3.14159265) * 0.14 * clLapelRamp * uContourMorph;
      clN = normalize(clN + vec3(vLapelProfile.w * clCurvSlope * 0.45, -clCurvSlope * 0.55, 0.0));
    }
  }
  // Metric rest-pose warp/weft interlacement (fwidth AA prevents wide-view moire shimmer across bust/waist folds)
  if (uClothGrain > 0.0005) {
    float clFreq = max(60.0, uWeaveFreq);
    vec2 clW = vClothMetres * clFreq * 6.2831853;
    vec2 clDeriv = fwidth(vClothMetres * clFreq);
    float clWeaveAA = 1.0 - smoothstep(0.32, 0.85, max(clDeriv.x, clDeriv.y));
    float clDiagPhase = uWeaveTwill * clW.y * 0.5;
    float clWarpSlope = cos(clW.x + clDiagPhase) * sin(clW.y);
    float clWeftSlope = sin(clW.x + clDiagPhase) * cos(clW.y);
    float clGrainGain = uClothGrain * clWeaveAA * uContourMorph;
    clN = normalize(clN + vec3(clWarpSlope * 0.24 * clGrainGain, clWeftSlope * 0.24 * clGrainGain, 0.0));
  }
  normal = clN;
}
`;

const FRAG_AOMAP_MODULATE = /* glsl */ `
if ((vLapelProfile.x < -0.15 || vLapelProfile.x > 0.20) && uContourMorph > 0.001) {
  float clP = vLapelProfile.x;
  float clT = clamp(vLapelProfile.y, 0.0, 1.0);
  float clTip = clamp(vLapelProfile.z, 0.0, 1.0);
  float clAO = 1.0;
  float clSheen = 0.0;
  if (clP < -0.15) {
    // Turned-under bottom hem strip (negative partKind prevents interpolation overlap with 0.0->0.85 lapel borders)
    float hemW = smoothstep(-0.15, -0.85, clP);
    clAO -= smoothstep(0.35, 1.0, clT) * 0.28 * hemW * uContourMorph;
    float hemStPx = fwidth(vClothMetres.x * 240.0);
    float hemStAA = 1.0 - smoothstep(0.35, 0.90, hemStPx);
    float hemSt = smoothstep(0.70, 0.94, sin(vClothMetres.x * 240.0 * 6.2831853)) * smoothstep(0.05, 0.25, clT) * (1.0 - smoothstep(0.28, 0.52, clT));
    clAO -= hemSt * 0.10 * hemStAA * hemW * uContourMorph;
    clSheen = sin(clT * 3.14159265) * 0.14 * hemW * uContourMorph;
  } else if (uCollarKind > 0.5) {
    if (uCollarKind < 1.5) {
      if (clP > 0.70) {
        // Soft crease shadow along top fold (clT ~ 0), outer edge thickness highlight & metric collar stitch
        clAO -= exp(-clT * 10.0) * (uCreaseAO * 0.55) * uContourMorph;
        clAO -= smoothstep(0.90, 1.0, clT) * (uCreaseAO * 0.34) * uContourMorph;
        float colStPx = fwidth(vClothMetres.x * 260.0);
        float colStAA = 1.0 - smoothstep(0.35, 0.90, colStPx);
        float colSt = smoothstep(0.72, 0.95, sin(vClothMetres.x * 260.0 * 6.2831853)) * smoothstep(0.82, 0.90, clT) * (1.0 - smoothstep(0.92, 0.98, clT));
        clAO -= colSt * 0.12 * colStAA * uContourMorph;
        clSheen = sin(clT * 3.14159265) * uEdgeBevel * 0.24 * uContourMorph;
      } else if (clP > 0.32) {
        // Stand tucked in shadow immediately beneath overhanging collar wing crest (clT -> 1.0)
        clAO -= exp(-(1.0 - clT) * 8.5) * uCreaseAO * uContourMorph;
      }
    } else {
      if (clP > 0.62) {
        float clLapelMask = smoothstep(0.62, 0.80, clP) * clTip;
        clAO -= exp(-clT * 7.5) * uCreaseAO * clLapelMask * uContourMorph;
        clAO -= smoothstep(0.88, 1.0, clT) * (uCreaseAO * 0.38) * clLapelMask * uContourMorph;
        clSheen = sin(clT * 3.14159265) * uEdgeBevel * 0.30 * clLapelMask * uContourMorph;
      } else if (clP > 0.32) {
        float clNeckGate = smoothstep(0.32, 0.42, clP) * (1.0 - smoothstep(0.50, 0.62, clP)) * smoothstep(0.28, 0.55, clTip);
        clAO -= smoothstep(0.75, 1.0, clT) * (uCreaseAO * 0.35) * clNeckGate * uContourMorph;
        clSheen = clT * uEdgeBevel * 0.16 * clNeckGate * uContourMorph;
      }
    }
  }
  clAO = clamp(clAO, 0.56, 1.0);
  reflectedLight.indirectDiffuse *= clAO;
  reflectedLight.directDiffuse *= mix(1.0, clAO, 0.60);
  reflectedLight.indirectSpecular += vec3(clSheen * 0.08);
  reflectedLight.directSpecular += vec3(clSheen * 0.06);
}
`;

/**
 * Patches raw GLSL vertex and fragment shader source with the collar/lapel hooks.
 * Exported separately so shader patching can be verified deterministically in Node tests.
 */
export function patchCollarLapelShaderSource(shader) {
  if (!shader || typeof shader.vertexShader !== 'string' || typeof shader.fragmentShader !== 'string') {
    return false;
  }
  if (shader.vertexShader.includes('aLapelProfile')) {
    return true;
  }
  const hasVertAnchors =
    shader.vertexShader.includes('#include <common>') &&
    shader.vertexShader.includes('#include <beginnormal_vertex>') &&
    shader.vertexShader.includes('#include <begin_vertex>') &&
    shader.vertexShader.includes('#include <project_vertex>');
  const hasFragAnchors =
    shader.fragmentShader.includes('#include <common>') &&
    shader.fragmentShader.includes('#include <normal_fragment_maps>') &&
    shader.fragmentShader.includes('#include <aomap_fragment>');

  if (!hasVertAnchors || !hasFragAnchors) {
    return false;
  }

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_COMMON_DECL}`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${VERT_BEGIN_NORMAL}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BEGIN_VERTEX}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_END_VARYING}`);

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAG_COMMON_DECL}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL_PERTURB}`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${FRAG_AOMAP_MODULATE}`);

  return true;
}

/**
 * Attaches the `onBeforeCompile` collar/lapel fold & contour morph pass onto a Three.js
 * `MeshStandardMaterial` (or updates uniforms if already attached).
 */
export function attachCollarLapelShader(material, config = {}) {
  if (!material) return material;
  if (!material.userData) material.userData = {};

  if (!material.userData.collarLapelUniforms) {
    material.userData.collarLapelUniforms = createCollarLapelUniforms(config);
  } else {
    updateCollarLapelUniforms(material, config);
  }

  if (!material.userData.hasCollarLapelShaderHook) {
    material.userData.hasCollarLapelShaderHook = true;
    material.customProgramCacheKey = () => COLLAR_LAPEL_CACHE_KEY;
    const prevOnBeforeCompile = typeof material.onBeforeCompile === 'function' ? material.onBeforeCompile : null;
    material.onBeforeCompile = (shader, renderer) => {
      if (prevOnBeforeCompile) prevOnBeforeCompile.call(material, shader, renderer);
      const boundUniforms = material.userData?.collarLapelUniforms || createCollarLapelUniforms(config);
      Object.assign(shader.uniforms, boundUniforms);
      patchCollarLapelShaderSource(shader);
    };
  }
  return material;
}
