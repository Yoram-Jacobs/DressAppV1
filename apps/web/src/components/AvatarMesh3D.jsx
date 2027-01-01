import React, { useMemo, useEffect, useRef, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import { poseAvatarGeometry } from '@/lib/footwearFitting';
import { resolveHairProperties } from '@/lib/avatarAnatomyHelpers';
import { applyAvatarAppearance } from './DynamicAvatar';
import { normalizeMaleAvatarScene } from '@/lib/avatarPosture';
import {
  buildHairStyleAddonGroup,
  computeHairAddonTransform,
  disposeHairStyleAddonGroup,
} from '@/lib/avatarHairBuilder3D';
import {
  MALE_GLB_URL,
  FEMALE_GLB_URL,
  getAvatarMetricTransform,
  retractCoveredAvatarSkin,
  enforceHairScalpClearance,
  bakeAvatarMorphTargets,
} from '@/lib/avatarAnatomyMath';

/**
 * AvatarMesh3D
 * 
 * High-fidelity 3D human avatar mesh rendered in real-world metric coordinates (meters).
 * Stands squarely on the studio pedestal at y = 0, facing +Z towards the camera.
 * Supports dynamic morph targets (height, weight, body shape, hair style/volume)
 * and customized skin tone, hair color/roughness, and modest undergarments.
 */
export default function AvatarMesh3D({
  isMale = false,
  skinColor = '#E0AC69',
  hair = {},
  hairProps: providedHairProps,
  morphInfluences = {},
  height = 170,
  meterScale = true,
  castShadow = true,
  receiveShadow = true,
  groupRef: externalGroupRef,
  footPose = null,
  coveredZones = null,
  onSceneUpdated = null,
}) {
  const modelUrl = isMale ? MALE_GLB_URL : FEMALE_GLB_URL;
  const { scene } = useGLTF(modelUrl);
  const internalRef = useRef(null);
  const groupRef = externalGroupRef || internalRef;
  const originalGeomMap = useRef(new WeakMap());
  const originalMorphDictMap = useRef(new WeakMap());
  const lastNotifiedSceneSigRef = useRef('');
  const lastAppliedAppearanceRef = useRef({ scene: null, sig: '' });
  const [bakedHairBox, setBakedHairBox] = useState(null);

  const hairProps = useMemo(() => {
    if (providedHairProps) return providedHairProps;
    return resolveHairProperties(hair, isMale);
  }, [providedHairProps, hair, isMale]);

  const effectiveMorphs = useMemo(() => {
    if ((coveredZones?.hasHoodOn || coveredZones?.hasHijab) && morphInfluences) {
      return Object.fromEntries(
        Object.entries(morphInfluences).map(([k, v]) => [
          k,
          k.startsWith('hair_') ? (coveredZones?.hasHijab ? 0 : Math.min(Number(v) || 0, 0.35)) : v,
        ])
      );
    }
    return morphInfluences;
  }, [morphInfluences, coveredZones?.hasHoodOn, coveredZones?.hasHijab]);

  // Clone GLTF scene and its materials, immediately applying custom avatar appearance
  // synchronously so Three.js NEVER renders an unstyled default avatar (eliminating the blink).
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
      if (node.isMesh && node.geometry) {
        delete node.userData.originalGeometry;
        originalGeomMap.current.set(node, node.geometry);
        originalMorphDictMap.current.set(
          node,
          node.morphTargetDictionary ? { ...node.morphTargetDictionary } : null
        );
      }
    });

    applyAvatarAppearance(clone, {
      skinColor,
      hairProps,
      isMale,
      morphInfluences: effectiveMorphs,
      castShadow,
      receiveShadow,
    });
    lastAppliedAppearanceRef.current = {
      scene: clone,
      sig: JSON.stringify([skinColor, hairProps?.color, hairProps?.roughness, hairProps?.metalness, isMale, castShadow, receiveShadow]),
    };

    return clone;
  }, [scene, skinColor, hairProps, isMale, effectiveMorphs, castShadow, receiveShadow]);

  // Heeled footwear, covered-skin retraction, and morph-target baking:
  // Bake active morph target deltas directly into static buffers and strip `morphAttributes`
  // so Three.js uses the lightweight non-morphed vertex shader every frame.
  // Works on per-instance geometry copies so the shared GLTF stays untouched.
  useEffect(() => {
    if (!clonedScene) return;
    const origGeomMap = originalGeomMap.current;
    const origMorphDictMap = originalMorphDictMap.current;
    const hasCoverage = Boolean(
      coveredZones &&
      (coveredZones.hasShoes || coveredZones.hasGloves || coveredZones.hasHeadwear || coveredZones.hasHijab || coveredZones.hasHoodOn)
    );
    let nextHairBox = null;
    clonedScene.traverse((node) => {
      const original = origGeomMap.get(node);
      if (!node.isMesh || !original) return;
      node.visible = true;
      if (node.geometry !== original) {
        node.geometry.dispose?.();
        node.geometry = original;
      }
      const savedDict = origMorphDictMap.get(node);
      if (savedDict && !node.morphTargetDictionary) {
        node.morphTargetDictionary = savedDict;
      }
      const matName = Array.isArray(node.material)
        ? node.material.map((m) => m?.name).join(' ')
        : (node.material?.name || '');
      const isHairNode = Boolean(
        (matName && matName.toLowerCase().includes('hair')) ||
        (node.name && node.name.toLowerCase().includes('hair'))
      );
      const isSkinNode = Boolean(
        (matName && matName.toLowerCase().includes('skin')) ||
        (node.name && node.name.toLowerCase().includes('skin'))
      );
      if (isHairNode && !isSkinNode && coveredZones?.hasHijab) {
        node.visible = false;
        return;
      }
      const isNailsNode = Boolean(
        (matName && matName.includes('nails')) ||
        (node.name && node.name.includes('nails'))
      );
      if (isNailsNode && coveredZones?.hasShoes && coveredZones?.shoeKind !== 'sandal') {
        if (!original.boundingBox) original.computeBoundingBox?.();
        if (original.boundingBox && original.boundingBox.max.y < 0.25) {
          node.visible = false;
          return;
        }
      }
      if (isNailsNode && coveredZones?.hasGloves && coveredZones?.gloveStyle !== 'fingerless') {
        if (!original.boundingBox) original.computeBoundingBox?.();
        if (original.boundingBox && original.boundingBox.min.y > 0.65 && original.boundingBox.max.y < 1.05) {
          node.visible = false;
          return;
        }
      }
      if (!original.attributes?.position) return;
      const hasMorphAttributes = Boolean(
        original.morphAttributes &&
        ((original.morphAttributes.position?.length || 0) > 0 ||
          (original.morphAttributes.normal?.length || 0) > 0)
      );
      if (!original.boundingBox) original.computeBoundingBox?.();
      const shouldFixHairScalp = Boolean(
        isHairNode && !isSkinNode && !(coveredZones?.hasHeadwear || coveredZones?.hasHijab)
      );
      // Skip hair/head-only meshes located high above the shoulders unless a hat, hijab, or hood-on is worn
      const skipRetractAndPose = Boolean(
        original.boundingBox &&
        original.boundingBox.min.y > 1.42 &&
        !(coveredZones?.hasHeadwear || coveredZones?.hasHijab || coveredZones?.hasHoodOn)
      );
      const shouldRetract = hasCoverage && !skipRetractAndPose;
      const shouldPoseFeet = Boolean(
        footPose?.active &&
        !skipRetractAndPose &&
        (!original.boundingBox || original.boundingBox.min.y <= 0.2)
      );
      if (!hasMorphAttributes && !shouldRetract && !shouldPoseFeet && !shouldFixHairScalp) return;

      const bakedGeo = bakeAvatarMorphTargets(
        original,
        savedDict,
        effectiveMorphs,
        {
          preserveMorphsForPose: shouldPoseFeet,
          transformBase: shouldRetract
            ? (geo) => retractCoveredAvatarSkin(geo, coveredZones, isMale, node.name, matName)
            : null,
          postCloneTransform: (shouldPoseFeet || shouldFixHairScalp)
            ? (geo) => {
                if (shouldPoseFeet) poseAvatarGeometry(geo, footPose);
                if (shouldFixHairScalp) enforceHairScalpClearance(geo, isMale, node.name, matName);
              }
            : null,
        }
      );
      if (bakedGeo) {
        node.geometry = bakedGeo;
        node.morphTargetInfluences = undefined;
        node.morphTargetDictionary = undefined;
      }
      if (isHairNode && !isSkinNode && node.visible && node.geometry?.attributes?.position) {
        node.geometry.computeBoundingBox?.();
        if (node.geometry.boundingBox) {
          nextHairBox = node.geometry.boundingBox.clone();
        }
      }
    });

    setBakedHairBox((prev) => {
      if (!nextHairBox) return prev ? null : prev;
      if (
        prev &&
        Math.abs(prev.max.y - nextHairBox.max.y) < 1e-4 &&
        Math.abs(prev.min.z - nextHairBox.min.z) < 1e-4
      ) {
        return prev;
      }
      return nextHairBox;
    });

    const morphSig = Object.entries(effectiveMorphs || {})
      .map(([k, v]) => `${k}:${Number(v || 0).toFixed(3)}`)
      .join(',');
    const sceneSig = [
      isMale ? 1 : 0,
      footPose?.active ? 1 : 0,
      Number(footPose?.groupLift || 0).toFixed(3),
      coveredZones?.hasShoes ? 1 : 0,
      coveredZones?.hasGloves ? 1 : 0,
      coveredZones?.hasHeadwear ? 1 : 0,
      coveredZones?.hasHijab ? 1 : 0,
      coveredZones?.hasHoodOn ? 1 : 0,
      coveredZones?.shoeKind || '',
      Number(coveredZones?.shoeCollar || 0).toFixed(3),
      coveredZones?.gloveStyle || '',
      morphSig,
    ].join('|');
    if (sceneSig !== lastNotifiedSceneSigRef.current) {
      lastNotifiedSceneSigRef.current = sceneSig;
      onSceneUpdated?.();
    }

    return () => {
      // Clean up cloned geometries when unmounting or dependencies change
      if (!clonedScene) return;
      clonedScene.traverse((node) => {
        const original = origGeomMap.get(node);
        if (node.isMesh && node.geometry && original && node.geometry !== original) {
          node.geometry.dispose?.();
          node.geometry = original;
        }
        const savedDict = origMorphDictMap.get(node);
        if (node.isMesh && savedDict && !node.morphTargetDictionary) {
          node.morphTargetDictionary = savedDict;
        }
      });
    };
  }, [clonedScene, footPose, coveredZones, isMale, effectiveMorphs, onSceneUpdated]);

  // Clean up cloned materials and textures upon unmount
  useEffect(() => {
    const origGeomMap = originalGeomMap.current;
    return () => {
      if (!clonedScene) return;
      clonedScene.traverse((node) => {
        if (node.isMesh) {
          const original = origGeomMap.get(node);
          if (node.geometry && original && node.geometry !== original) {
            node.geometry.dispose?.();
          }
          if (node.material) {
            if (Array.isArray(node.material)) {
              node.material.forEach((m) => m?.dispose?.());
            } else {
              node.material?.dispose?.();
            }
          }
        }
      });
    };
  }, [clonedScene]);

  // Metric scaling and floor positioning
  const transform = useMemo(() => {
    if (!meterScale) {
      return {
        scale: [1, 1, 1],
        position: [0, 0, 0],
      };
    }
    return getAvatarMetricTransform({ isMale, height, morphInfluences });
  }, [height, isMale, morphInfluences, meterScale]);

  // Reactive updates for prop changes (skips redundant needsUpdate pass when clonedScene just applied identical appearance)
  useEffect(() => {
    if (!clonedScene) return;
    const appearanceSig = JSON.stringify([skinColor, hairProps?.color, hairProps?.roughness, hairProps?.metalness, isMale, castShadow, receiveShadow]);
    if (
      lastAppliedAppearanceRef.current.scene === clonedScene &&
      lastAppliedAppearanceRef.current.sig === appearanceSig
    ) {
      return;
    }
    lastAppliedAppearanceRef.current = { scene: clonedScene, sig: appearanceSig };
    applyAvatarAppearance(clonedScene, {
      skinColor,
      hairProps,
      isMale,
      morphInfluences: effectiveMorphs,
      castShadow,
      receiveShadow,
    });
  }, [clonedScene, skinColor, hairProps, isMale, effectiveMorphs, castShadow, receiveShadow]);

  // Procedural 3D hairstyle attachment (ponytail, bun, braid, male long drape)
  const hairHiddenByCoverage = Boolean(
    coveredZones?.hasHijab || coveredZones?.hasHoodOn || coveredZones?.hasHeadwear
  );
  const backLayerMode = coveredZones?.hasHoodOff
    ? (coveredZones?.hasOuterOverHood ? 'hood_over_outer' : 'hood_off')
    : (coveredZones?.hasOuterwear ? 'outerwear' : 'none');
  const hairAddonGroup = useMemo(() => {
    const mode = hairProps?.styleAddon;
    if (!mode || mode === 'none' || hairHiddenByCoverage) return null;
    const { anchor, scale } = computeHairAddonTransform(bakedHairBox, isMale, effectiveMorphs);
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
      backLayerMode,
      castShadow,
      receiveShadow,
    });
  }, [
    hairProps?.styleAddon,
    hairProps?.lengthBucket,
    hairProps?.textureType,
    hairProps?.color,
    hairProps?.roughness,
    hairProps?.metalness,
    hairHiddenByCoverage,
    backLayerMode,
    bakedHairBox,
    isMale,
    effectiveMorphs,
    castShadow,
    receiveShadow,
  ]);

  useEffect(() => {
    return () => {
      disposeHairStyleAddonGroup(hairAddonGroup);
    };
  }, [hairAddonGroup]);

  if (!clonedScene) return null;

  return (
    <group ref={groupRef} position={transform.position} scale={transform.scale}>
      <primitive object={clonedScene} />
      {hairAddonGroup ? <primitive object={hairAddonGroup} /> : null}
    </group>
  );
}

useGLTF.preload(MALE_GLB_URL);
useGLTF.preload(FEMALE_GLB_URL);
