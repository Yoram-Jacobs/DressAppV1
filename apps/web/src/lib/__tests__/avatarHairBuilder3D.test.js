import * as THREE from 'three';
import {
  buildHairStyleAddonGroup,
  computeHairAddonTransform,
  disposeHairStyleAddonGroup,
} from '../avatarHairBuilder3D';
import { createRealisticTopGeometry } from '../garmentBuilder3D';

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

  test('braid, ponytail, and bun embed cleanly inside the rear hair skullcap and follow legs_long / legs_short head shifts', () => {
    const restFemaleHairBox = new THREE.Box3(
      new THREE.Vector3(-0.088, 1.531, -0.064),
      new THREE.Vector3(0.088, 1.690, 0.142)
    );
    const { anchor, scale } = computeHairAddonTransform(restFemaleHairBox, false, {});
    // Anchor sits inside rear skullcap (between minZ=-0.064 and occiput interior) at mid-occiput Y
    expect(anchor[1]).toBeGreaterThan(restFemaleHairBox.min.y + 0.03);
    expect(anchor[1]).toBeLessThan(restFemaleHairBox.max.y - 0.08);
    expect(anchor[2]).toBeGreaterThan(restFemaleHairBox.min.z + 0.008);

    // Every updo addon must overlap into the rear skullcap (max.z > restFemaleHairBox.min.z + 0.015)
    // so there is zero air gap between head and braid/ponytail/bun from side profile.
    for (const styleAddon of ['braid', 'ponytail', 'bun']) {
      const grp = buildHairStyleAddonGroup({
        styleAddon,
        lengthBucket: 'long',
        textureType: 'straight',
        color: '#D4AF6A',
        isMale: false,
        anchor,
        scale,
      });
      const box = computeGroupBounds(grp);
      expect(box.max.z).toBeGreaterThan(restFemaleHairBox.min.z + 0.015);
      // Braid stays anatomically close behind upper back (resting against body, never floating > 3 cm away)
      if (styleAddon === 'braid') {
        expect(box.min.z).toBeLessThan(-0.085);
        expect(box.min.z).toBeGreaterThan(-0.115);
      }
      disposeHairStyleAddonGroup(grp);
    }

    // Fallback transform without bakedHairBox still tracks legs_long (+0.228m) and legs_short (-0.110m)
    const restFallback = computeHairAddonTransform(null, false, {});
    const longLegsFallback = computeHairAddonTransform(null, false, { legs_long: 1 });
    const shortLegsFallback = computeHairAddonTransform(null, false, { legs_short: 1 });
    expect(longLegsFallback.anchor[1] - restFallback.anchor[1]).toBeCloseTo(0.228, 2);
    expect(restFallback.anchor[1] - shortLegsFallback.anchor[1]).toBeCloseTo(0.110, 2);
  });

  test('braid and ponytail drape strictly outside a folded hoodie hood (both standalone and hoodie under jacket)', () => {
    for (const [isMale, hasOuter, styleAddon] of [
      [false, false, 'braid'],
      [false, true, 'braid'],
      [false, false, 'ponytail'],
      [true, false, 'braid'],
      [true, true, 'braid'],
    ]) {
      const hoodie = createRealisticTopGeometry({
        isMale,
        isOuterwear: !hasOuter,
        hasOuterwear: hasOuter,
        isHooded: true,
        hoodMode: 'off',
        pullHoodOverOuterwear: hasOuter,
        outerLayerClearance: hasOuter ? 0.038 : 0,
        hasSleeves: true,
        sleeveFactor: 1.0,
        garmentText: 'Purple Pullover Hoodie',
      });
      const hPos = hoodie.attributes.position;
      const g3 = hoodie.groups.find((g) => g.materialIndex === 3);
      const hIdx = hoodie.index.array;
      const hoodPts = [];
      for (let k = g3.start; k < g3.start + g3.count; k++) {
        const vi = hIdx[k];
        const x = hPos.getX(vi);
        if (Math.abs(x) < 0.055) hoodPts.push([x, hPos.getY(vi), hPos.getZ(vi)]);
      }

      const { anchor, scale } = computeHairAddonTransform(null, isMale, {});
      const grp = buildHairStyleAddonGroup({
        styleAddon,
        lengthBucket: 'long',
        isMale,
        anchor,
        scale,
        backLayerMode: hasOuter ? 'hood_over_outer' : 'hood_off',
      });
      grp.updateMatrixWorld(true);

      let minClearMM = Infinity;
      const frontGapByY = new Map();
      const v = new THREE.Vector3();
      grp.traverse((child) => {
        if (!child.isMesh || child.name === 'avatar_hair_root_tuft') return;
        const p = child.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(child.matrixWorld);
          let minHoodZ = Infinity;
          for (let h = 0; h < hoodPts.length; h++) {
            if (Math.abs(hoodPts[h][1] - v.y) <= 0.014 && Math.abs(hoodPts[h][0] - v.x) <= 0.018) {
              if (hoodPts[h][2] < minHoodZ) minHoodZ = hoodPts[h][2];
            }
          }
          if (minHoodZ < Infinity) {
            const clr = (minHoodZ - v.z) * 1000;
            minClearMM = Math.min(minClearMM, clr);
            const yb = Math.round(v.y * 50);
            const prev = frontGapByY.get(yb);
            if (prev === undefined || clr < prev) frontGapByY.set(yb, clr);
          }
        }
      });

      // Every vertex of the braid/ponytail must sit strictly outside the folded hood surface...
      expect(minClearMM).toBeGreaterThan(0.5);
      // ...and across the main hood drape zone (`y <= 1.44` F / `y <= 1.50` M), braids must rest
      // closely against the hood contour under gravity (never floating 40-70mm in midair!)
      if (styleAddon === 'braid') {
        const yMaxHoodBody = isMale ? 1.50 : 1.44;
        const bodyGaps = [...frontGapByY.entries()]
          .filter(([yb]) => yb / 50 <= yMaxHoodBody)
          .map(([, gap]) => gap);
        expect(Math.max(...bodyGaps)).toBeLessThan(hasOuter ? 32.0 : 26.0);
      }
      disposeHairStyleAddonGroup(grp);
    }
  });
});
