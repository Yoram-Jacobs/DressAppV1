import React, { useMemo, useEffect, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { poseAvatarGeometry } from '@/lib/footwearFitting';
import { resolveHairProperties, applyAvatarAppearance } from './DynamicAvatar';
import { normalizeMaleAvatarScene } from '@/lib/avatarPosture';
import {
  MALE_GLB_URL,
  FEMALE_GLB_URL,
  getAvatarMetricTransform,
  retractCoveredAvatarSkin,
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
}) {
  const modelUrl = isMale ? MALE_GLB_URL : FEMALE_GLB_URL;
  const { scene } = useGLTF(modelUrl);
  const internalRef = useRef(null);
  const groupRef = externalGroupRef || internalRef;
  const originalGeomMap = useRef(new WeakMap());

  const hairProps = useMemo(() => {
    if (providedHairProps) return providedHairProps;
    return resolveHairProperties(hair, isMale);
  }, [providedHairProps, hair, isMale]);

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
      }
    });

    applyAvatarAppearance(clone, {
      skinColor,
      hairProps,
      isMale,
      morphInfluences,
      castShadow,
      receiveShadow,
    });

    return clone;
  }, [scene, skinColor, hairProps, isMale, morphInfluences, castShadow, receiveShadow]);

  // Heeled footwear & covered-skin retraction: re-pose the feet (heel raised, pivot about
  // the ball of the foot) and retract covered skin zones so skin never bleeds through garments.
  // Works on per-instance geometry copies so the shared GLTF stays untouched.
  useEffect(() => {
    if (!clonedScene) return;
    const hasCoverage = Boolean(
      coveredZones &&
      (coveredZones.hasShoes || coveredZones.hasGloves || coveredZones.hasHeadwear || coveredZones.hasHijab || coveredZones.hasHoodOn)
    );
    clonedScene.traverse((node) => {
      const original = originalGeomMap.current.get(node);
      if (!node.isMesh || !original) return;
      node.visible = true;
      if (node.geometry !== original) {
        node.geometry.dispose?.();
        node.geometry = original;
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
      if (!footPose?.active && !hasCoverage) return;
      if (!original.boundingBox) original.computeBoundingBox?.();
      // Skip hair/head-only meshes located high above the shoulders unless a hat, hijab, or hood-on is worn
      if (original.boundingBox && original.boundingBox.min.y > 1.42 && !(coveredZones?.hasHeadwear || coveredZones?.hasHijab || coveredZones?.hasHoodOn)) return;
      let nextGeo = original.clone();
      if (hasCoverage) {
        nextGeo = retractCoveredAvatarSkin(nextGeo, coveredZones, isMale, node.name, matName);
      }
      if (footPose?.active && (!original.boundingBox || original.boundingBox.min.y <= 0.2)) {
        nextGeo = poseAvatarGeometry(nextGeo, footPose);
      }
      node.geometry = nextGeo;
    });

    return () => {
      // Clean up cloned geometries when unmounting or dependencies change
      if (!clonedScene) return;
      clonedScene.traverse((node) => {
        const original = originalGeomMap.current.get(node);
        if (node.isMesh && node.geometry && original && node.geometry !== original) {
          node.geometry.dispose?.();
          node.geometry = original;
        }
      });
    };
  }, [clonedScene, footPose, coveredZones, isMale]);

  // Clean up cloned materials and textures upon unmount
  useEffect(() => {
    return () => {
      if (!clonedScene) return;
      clonedScene.traverse((node) => {
        if (node.isMesh) {
          const original = originalGeomMap.current.get(node);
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

  // Reactive updates for prop changes (ensures re-rendering when colors or morphs update)
  useEffect(() => {
    if (!clonedScene) return;
    const effectiveMorphs = (coveredZones?.hasHoodOn || coveredZones?.hasHijab) && morphInfluences
      ? Object.fromEntries(
          Object.entries(morphInfluences).map(([k, v]) => [
            k,
            k.startsWith('hair_') ? (coveredZones?.hasHijab ? 0 : Math.min(Number(v) || 0, 0.35)) : v,
          ])
        )
      : morphInfluences;
    applyAvatarAppearance(clonedScene, {
      skinColor,
      hairProps,
      isMale,
      morphInfluences: effectiveMorphs,
      castShadow,
      receiveShadow,
    });
  }, [clonedScene, skinColor, hairProps, isMale, morphInfluences, coveredZones?.hasHoodOn, coveredZones?.hasHijab, castShadow, receiveShadow]);

  if (!clonedScene) return null;

  return (
    <group ref={groupRef} position={transform.position} scale={transform.scale}>
      <primitive object={clonedScene} />
    </group>
  );
}

useGLTF.preload(MALE_GLB_URL);
useGLTF.preload(FEMALE_GLB_URL);
