import * as THREE from 'three';

export const MODERN_UNDERWEAR_CACHE_KEY = 'dressapp-modern-bikini-v1';
export const BIKINI_BODY_HEX = '#364152';
export const BIKINI_TRIM_HEX = '#232B38';

const VERT_COMMON_DECL = /* glsl */ `
varying vec3 vAvatarRestPos;
`;

const VERT_BEGIN_VERTEX = /* glsl */ `
vAvatarRestPos = position;
`;

const FRAG_COMMON_DECL = /* glsl */ `
uniform float uBikiniIsMale;
uniform vec3 uBikiniBodyColor;
uniform vec3 uBikiniTrimColor;
varying vec3 vAvatarRestPos;

float evalModernBikiniSdf(vec3 p, float isMale, out float trimWeight) {
  trimWeight = 0.0;
  float ax = abs(p.x);
  if (ax >= 0.225) return 1.0;

  bool inPelvisBand = p.y >= 0.77 && p.y <= 1.04;
  bool inBustBand = isMale < 0.5 && p.y >= 1.13 && p.y <= 1.31;
  if (!inPelvisBand && !inBustBand) return 1.0;

  float cz = isMale > 0.5 ? 0.015 : 0.025;
  float frontW = smoothstep(-0.025, 0.035, p.z - cz);

  float dResult = 1.0;

  if (inPelvisBand) {
    float sideX = isMale > 0.5 ? 0.168 : 0.166;
    float bridgeX = 0.028;
    float tLeg = clamp((ax - bridgeX) / (sideX - bridgeX), 0.0001, 1.0);
    float hipRamp = smoothstep(0.0, sideX, ax);

    // Smooth low-rise bikini waistband (gentle front U-dip, level across iliac hips & back — no bat wings)
    float yTopFront = (isMale > 0.5 ? 0.978 : 0.942) + (isMale > 0.5 ? 0.012 : 0.020) * hipRamp;
    float yTopBack = isMale > 0.5 ? 0.990 : 0.968;
    float yTop = mix(yTopBack, yTopFront, frontW);

    // Sleek diagonal leg openings from flat crotch gusset up to clean 3.8-4.8 cm hip straps
    float strapH = isMale > 0.5 ? 0.048 : 0.038;
    float yHipBot = yTop - strapH;
    float yCrotchBot = isMale > 0.5 ? 0.840 : 0.798;
    float yBotFront = yCrotchBot + (yHipBot - yCrotchBot) * pow(tLeg, 0.88);
    float yBotBack = yCrotchBot + (yHipBot - yCrotchBot) * pow(tLeg, 1.38);
    float yBot = mix(yBotBack, yBotFront, frontW);

    float dBriefs = max(max(p.y - yTop, yBot - p.y), ax - 0.205);
    if (dBriefs < 0.008) {
      float bandDist = max(0.0, yTop - p.y);
      float waistTrim = 1.0 - smoothstep(0.0065, 0.0095, bandDist);
      float stitchLine = smoothstep(0.0008, 0.0, abs(bandDist - 0.0082)) * 0.45;
      trimWeight = max(waistTrim, stitchLine);
    }
    dResult = min(dResult, dBriefs);
  }

  if (inBustBand) {
    // Modern sculpted sweetheart bikini bralette/bandeau for female avatar
    float cupCurve = sin(clamp(ax / 0.150, 0.0, 1.0) * 3.14159265);
    float bustTopFront = 1.228 + 0.048 * cupCurve;
    float bustTopBack = 1.210;
    float bustTop = mix(bustTopBack, bustTopFront, frontW);

    float bustBotFront = 1.150 + 0.012 * (1.0 - clamp(ax / 0.120, 0.0, 1.0));
    float bustBotBack = 1.158;
    float bustBot = mix(bustBotBack, bustBotFront, frontW);

    float dTop = max(max(p.y - bustTop, bustBot - p.y), ax - 0.180);
    if (dTop < 0.008 && dTop <= dResult) {
      float underDist = max(0.0, p.y - bustBot);
      float topTrim = 1.0 - smoothstep(0.0055, 0.0085, underDist);
      trimWeight = max(trimWeight, topTrim);
    }
    dResult = min(dResult, dTop);
  }

  return dResult;
}
`;

const FRAG_COLOR_MODULATE = /* glsl */ `
float bikiniTrimW = 0.0;
float bikiniSdf = evalModernBikiniSdf(vAvatarRestPos, uBikiniIsMale, bikiniTrimW);
float bikiniAA = max(fwidth(bikiniSdf), 0.0008);
float bikiniCoverage = clamp(0.5 - bikiniSdf / bikiniAA, 0.0, 1.0);
if (bikiniCoverage > 0.001) {
  vec3 bikiniRgb = mix(uBikiniBodyColor, uBikiniTrimColor, bikiniTrimW);
  diffuseColor.rgb = mix(diffuseColor.rgb, bikiniRgb, bikiniCoverage);
}
`;

const FRAG_ROUGHNESS_MODULATE = /* glsl */ `
if (bikiniCoverage > 0.001) {
  float bikiniRough = mix(0.64, 0.48, bikiniTrimW);
  roughnessFactor = mix(roughnessFactor, bikiniRough, bikiniCoverage);
}
`;

export function createModernUnderwearUniforms({ isMale = false } = {}) {
  return {
    uBikiniIsMale: { value: isMale ? 1.0 : 0.0 },
    uBikiniBodyColor: { value: new THREE.Color(BIKINI_BODY_HEX) },
    uBikiniTrimColor: { value: new THREE.Color(BIKINI_TRIM_HEX) },
  };
}

/**
 * Patches Three.js MeshStandardMaterial GLSL sources to render sleek modern bikini
 * underwear seamlessly across `MBlab_generic` and `MBLab_skin3`.
 */
export function patchModernUnderwearShaderSource(shader) {
  if (!shader || typeof shader.vertexShader !== 'string' || typeof shader.fragmentShader !== 'string') {
    return false;
  }
  if (shader.vertexShader.includes('vAvatarRestPos')) {
    return true;
  }
  const hasVertAnchors =
    shader.vertexShader.includes('#include <common>') &&
    shader.vertexShader.includes('#include <begin_vertex>');
  const hasFragAnchors =
    shader.fragmentShader.includes('#include <common>') &&
    shader.fragmentShader.includes('#include <color_fragment>') &&
    shader.fragmentShader.includes('#include <roughnessmap_fragment>');

  if (!hasVertAnchors || !hasFragAnchors) {
    return false;
  }

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_COMMON_DECL}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_BEGIN_VERTEX}`);

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAG_COMMON_DECL}`)
    .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR_MODULATE}`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_ROUGHNESS_MODULATE}`);

  return true;
}

/**
 * Attaches or updates the modern bikini shader hook on cloned avatar skin/generic materials.
 */
export function attachModernUnderwearShader(material, { isMale = false } = {}) {
  if (!material) return material;
  if (!material.userData) material.userData = {};

  if (!material.userData.modernUnderwearUniforms) {
    material.userData.modernUnderwearUniforms = createModernUnderwearUniforms({ isMale });
  } else {
    material.userData.modernUnderwearUniforms.uBikiniIsMale.value = isMale ? 1.0 : 0.0;
  }

  if (!material.userData.hasModernUnderwearHook) {
    material.userData.hasModernUnderwearHook = true;
    material.customProgramCacheKey = () => MODERN_UNDERWEAR_CACHE_KEY;
    const prevOnBeforeCompile = typeof material.onBeforeCompile === 'function' ? material.onBeforeCompile : null;
    material.onBeforeCompile = (shader, renderer) => {
      if (prevOnBeforeCompile) prevOnBeforeCompile.call(material, shader, renderer);
      const boundUniforms = material.userData?.modernUnderwearUniforms || createModernUnderwearUniforms({ isMale });
      Object.assign(shader.uniforms, boundUniforms);
      patchModernUnderwearShaderSource(shader);
    };
  }
  return material;
}
