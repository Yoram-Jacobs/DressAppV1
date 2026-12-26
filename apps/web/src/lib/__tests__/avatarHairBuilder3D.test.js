import * as THREE from 'three';
import {
  buildHairStyleAddonGroup,
  computeHairAddonTransform,
  disposeHairStyleAddonGroup,
} from '../avatarHairBuilder3D';

function computeGroupBounds(group) {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3();
  group.traverse((child) => {
    if (child.isMesh && child.geometry) {
      child.geometry.computeBoundingBox();
      if (child.geometry.boundingBox) {
        const b = child.geometry.boundingBox.clone().applyMatrix4(child.matrixWorld);
        box.union(b);
      }
    }
  });
  return box;
}

describe('avatarHairBuilder3D', () => {
  test('returns null for styleAddon=none', () => {
    expect(buildHairStyleAddonGroup({ styleAddon: 'none' })).toBeNull();
    expect(buildHairStyleAddonGroup({})).toBeNull();
  });

  test('builds tapered multi-strand ponytail scaling strictly by hair length (short < medium < long)', () => {
    const shortGroup = buildHairStyleAddonGroup({
      styleAddon: 'ponytail',
      lengthBucket: 'short',
      textureType: 'straight',
      color: '#D4AF6A',
      isMale: false,
    });
    const mediumGroup = buildHairStyleAddonGroup({
      styleAddon: 'ponytail',
      lengthBucket: 'medium',
      textureType: 'straight',
      color: '#D4AF6A',
      isMale: false,
    });
    const longGroup = buildHairStyleAddonGroup({
      styleAddon: 'ponytail',
      lengthBucket: 'long',
      textureType: 'straight',
      color: '#D4AF6A',
      isMale: false,
    });

    const bShort = computeGroupBounds(shortGroup);
    const bMed = computeGroupBounds(mediumGroup);
    const bLong = computeGroupBounds(longGroup);

    const hShort = bShort.max.y - bShort.min.y;
    const hMed = bMed.max.y - bMed.min.y;
    const hLong = bLong.max.y - bLong.min.y;

    expect(hShort).toBeGreaterThan(0.10);
    expect(hMed).toBeGreaterThan(hShort + 0.06);
    expect(hLong).toBeGreaterThan(hMed + 0.09);

    // Must extend well behind the female occiput (-0.052) and clear the upper back (-0.066)
    expect(bLong.min.z).toBeLessThan(-0.12);

    // Verify all vertices and normals are finite
    longGroup.traverse((child) => {
      if (child.isMesh) {
        const pos = child.geometry.attributes.position.array;
        const nrm = child.geometry.attributes.normal.array;
        for (let i = 0; i < pos.length; i++) {
          expect(Number.isFinite(pos[i])).toBe(true);
        }
        for (let i = 0; i < nrm.length; i++) {
          expect(Number.isFinite(nrm[i])).toBe(true);
        }
      }
    });

    disposeHairStyleAddonGroup(shortGroup);
    disposeHairStyleAddonGroup(mediumGroup);
    disposeHairStyleAddonGroup(longGroup);
  });

  test('builds fuller volume for curly/coily ponytails than straight', () => {
    const straight = buildHairStyleAddonGroup({
      styleAddon: 'ponytail',
      lengthBucket: 'long',
      textureType: 'straight',
      isMale: false,
    });
    const coily = buildHairStyleAddonGroup({
      styleAddon: 'ponytail',
      lengthBucket: 'long',
      textureType: 'coily',
      isMale: false,
    });

    const bStraight = computeGroupBounds(straight);
    const bCoily = computeGroupBounds(coily);
    expect(bCoily.max.x - bCoily.min.x).toBeGreaterThan(bStraight.max.x - bStraight.min.x);

    disposeHairStyleAddonGroup(straight);
    disposeHairStyleAddonGroup(coily);
  });

  test('builds bun, braid, and male long_back addons with valid back projection', () => {
    for (const cfg of [
      { styleAddon: 'bun', lengthBucket: 'long', textureType: 'straight', isMale: false },
      { styleAddon: 'braid', lengthBucket: 'long', textureType: 'wavy', isMale: false },
      { styleAddon: 'long_back', lengthBucket: 'long', textureType: 'straight', isMale: true },
    ]) {
      const grp = buildHairStyleAddonGroup({ ...cfg, color: '#3B2316' });
      expect(grp).not.toBeNull();
      const box = computeGroupBounds(grp);
      expect(box.min.z).toBeLessThan(-0.09);
      disposeHairStyleAddonGroup(grp);
    }
  });

  test('computeHairAddonTransform tracks tall/short morphs and baked hair bounding box', () => {
    const tallBox = new THREE.Box3(
      new THREE.Vector3(-0.1, 1.9, -0.078),
      new THREE.Vector3(0.1, 2.107, 0.14)
    );
    const shortBox = new THREE.Box3(
      new THREE.Vector3(-0.1, 1.15, -0.060),
      new THREE.Vector3(0.1, 1.285, 0.14)
    );
    const tTall = computeHairAddonTransform(tallBox, false, { tall: 1 });
    const tShort = computeHairAddonTransform(shortBox, false, { short: 1 });

    expect(tTall.scale).toBeGreaterThan(1.2);
    expect(tShort.scale).toBeLessThan(0.8);
    expect(tTall.anchor[1]).toBeGreaterThan(tShort.anchor[1] + 0.7);
    expect(tTall.anchor[2]).toBeLessThan(tShort.anchor[2]);
  });
});
