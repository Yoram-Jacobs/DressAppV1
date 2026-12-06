import { hasUnicodeTerm } from './unicodeMatch';

/**
 * Garment collar/lapel modes supported by the GPU `onBeforeCompile` pass.
 */
export const COLLAR_LAPEL_KINDS = Object.freeze({
  NONE: 0,
  SHIRT: 1,
  OUTERWEAR_LAPEL: 2,
});

export const COLLAR_LAPEL_CACHE_KEY = 'dressapp-collar-lapel-v1';

const RE_BLAZER_OUTER = /\b(blazer|suit\s*jacket|sport\s*coat|tuxedo)\b|בלייזר|מקטורן/i;
const RE_JACKET_OUTER = /\b(jacket|coat|trench|cardigan|overcoat|peacoat|parka|bomber|denim\s*jacket|leather\s*jacket|moto)\b|ז'קט|ג'קט|מעיל|קרדיגן/i;
const RE_COLLARED_SHIRT = /\b(?:dress\s*shirt|oxford|button[-\s]?(?:down|up)|collared|polo|flannel|chambray|linen\s*shirt|denim\s*shirt|chemise|camisa|hemd)\b|מכופתרת|חולצת\s*כפתורים|חולצה\s*אלגנטית|צווארון|פולו/i;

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
    return {
      kind: COLLAR_LAPEL_KINDS.OUTERWEAR_LAPEL,
      isOpen: 1,
      lapelRoll: resolvedTailoredBlazer ? 0.0068 : 0.0054,
      collarSpread: resolvedTailoredBlazer ? 0.0028 : 0.0020,
      contourMorph: 1.0,
      creaseAO: resolvedTailoredBlazer ? 0.26 : 0.20,
      edgeBevel: resolvedTailoredBlazer ? 0.20 : 0.16,
      clothGrain: resolvedTailoredBlazer ? 0.045 : 0.035,
    };
  }

  const resolvedCollared =
    typeof isCollaredShirt === 'boolean'
      ? isCollaredShirt
      : ['top', 'dress'].includes(slot) && hasUnicodeTerm(txt, RE_COLLARED_SHIRT);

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
      clothGrain: 0.03,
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
  return true;
}

const VERT_COMMON_DECL = /* glsl */ `
attribute vec4 aLapelProfile;
uniform float uCollarKind;
uniform float uIsOpen;
uniform float uLapelRoll;
uniform float uCollarSpread;
uniform float uContourMorph;
varying vec4 vLapelProfile;
varying vec3 vLapelViewNormal;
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
    float clTilt = (uCollarKind < 1.5 ? 0.20 : 0.28) * clSlope * mix(0.45, 1.0, clamp(aLapelProfile.z, 0.0, 1.0));
    objectNormal = normalize(objectNormal + clRollDir * clTilt);
  } else if (aLapelProfile.x > 0.32 && aLapelProfile.x < 0.58) {
    objectNormal = normalize(objectNormal + vec3(0.0, 0.08 * clSlope, 0.0));
  }
}
`;

const VERT_BEGIN_VERTEX = /* glsl */ `
vLapelProfile = aLapelProfile;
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
    // Blazers & Tailored Jackets: chest lapel 3D fold loft + rolled back/side collar crest
    if (clKind > 0.65) {
      float clEdgeCurl = smoothstep(0.76, 1.0, clFoldT) * -0.22;
      float clLoft = (clArch + clEdgeCurl) * uLapelRoll * clTipW * uContourMorph;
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
uniform float uContourMorph;
varying vec4 vLapelProfile;
varying vec3 vLapelViewNormal;
`;

const FRAG_NORMAL_PERTURB = /* glsl */ `
if (vLapelProfile.x > 0.20 && uCollarKind > 0.5 && uContourMorph > 0.001) {
  float clFragT = clamp(vLapelProfile.y, 0.0, 1.0);
  vec3 clN = normalize( mix( normal, vLapelViewNormal, 0.35 ) );
  if (vLapelProfile.x > 0.65) {
    float clCurvSlope = cos(clFragT * 3.14159265) * 0.14 * mix(0.45, 1.0, vLapelProfile.z) * uContourMorph;
    clN = normalize(clN + vec3(vLapelProfile.w * clCurvSlope * 0.45, -clCurvSlope * 0.55, 0.0));
  }
  float clWeave = sin((clFragT * 42.0 + vLapelProfile.z * 18.0) * 3.14159265) * uClothGrain * uContourMorph;
  normal = normalize(clN + vec3(clWeave * 0.18, clWeave * 0.12, 0.0));
}
`;

const FRAG_AOMAP_MODULATE = /* glsl */ `
if (vLapelProfile.x > 0.20 && uCollarKind > 0.5 && uContourMorph > 0.001) {
  float clP = vLapelProfile.x;
  float clT = clamp(vLapelProfile.y, 0.0, 1.0);
  float clTip = clamp(vLapelProfile.z, 0.0, 1.0);
  float clAO = 1.0;
  float clSheen = 0.0;
  if (uCollarKind < 1.5) {
    if (clP > 0.70) {
      // Soft crease shadow along top fold (clT ~ 0) & crisp bevel edge along wing tip/hem (clT ~ 0.94)
      clAO -= exp(-clT * 10.0) * (uCreaseAO * 0.55) * uContourMorph;
      clAO -= smoothstep(0.90, 1.0, clT) * (uCreaseAO * 0.32) * uContourMorph;
      clSheen = sin(clT * 3.14159265) * uEdgeBevel * 0.22 * uContourMorph;
    } else if (clP > 0.32) {
      // Stand tucked in shadow immediately beneath overhanging collar wing crest (clT -> 1.0)
      clAO -= exp(-(1.0 - clT) * 8.5) * uCreaseAO * uContourMorph;
    }
  } else {
    if (clP > 0.65) {
      // Deep tailored V-gorge shadow under lapel fold + crisp pressed roll highlight along arched belly
      clAO -= exp(-clT * 7.5) * uCreaseAO * clTip * uContourMorph;
      clAO -= smoothstep(0.88, 1.0, clT) * (uCreaseAO * 0.38) * clTip * uContourMorph;
      clSheen = sin(clT * 3.14159265) * uEdgeBevel * 0.30 * clTip * uContourMorph;
    } else if (clP > 0.32) {
      clAO -= smoothstep(0.75, 1.0, clT) * (uCreaseAO * 0.35) * uContourMorph;
      clSheen = clT * uEdgeBevel * 0.16 * uContourMorph;
    }
  }
  clAO = clamp(clAO, 0.58, 1.0);
  reflectedLight.indirectDiffuse *= clAO;
  reflectedLight.directDiffuse *= mix(1.0, clAO, 0.65);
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
