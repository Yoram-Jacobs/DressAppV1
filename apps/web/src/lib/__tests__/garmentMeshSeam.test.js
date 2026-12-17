/**
 * Architectural seam & lazy code-splitting invariant tests for Candidate 2.
 * Pure Node/Jest checks — zero Three.js or React Three Fiber mocks.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  getAvatarMetricTransform,
  getTorsoSlice,
  getLegSlice,
  retractCoveredAvatarSkin,
} from '@/lib/avatarAnatomyMath';
import {
  normalizeGarmentRole,
  resolveGarmentSlot,
  resolveBackSynthesisProfile,
  isHoodedGarment,
} from '@/lib/garmentClassifier';
import { resolveNormalizedFootwearSpec } from '@/lib/footwearFitting';
import { extractImageAlphaBounds } from '@/lib/fabricPixelSynth';

const WEB_SRC = path.resolve(__dirname, '../..');

describe('GarmentMesh3D Candidate 2 architectural seam invariants', () => {
  test('Three-free pure modules have zero Three.js, React Three Fiber, Drei, or component imports', () => {
    const pureModules = [
      'lib/avatarAnatomyMath.js',
      'lib/garmentClassifier.js',
      'lib/fabricPixelSynth.js',
    ];
    const forbidden = [
      /\bfrom\s+['"]three['"]/,
      /\bfrom\s+['"]@react-three\//,
      /\bfrom\s+['"]react['"]/,
      /(?:from|require\s*\()\s*['"][^'"]*GarmentMesh3D/,
      /(?:from|require\s*\()\s*['"][^'"]*AvatarMesh3D/,
      /\.\/garmentBuilder3D\b/,
      /\.\/garmentSilhouette\b/,
      /\.\/gloveBuilder3D\b/,
    ];
    for (const rel of pureModules) {
      const src = fs.readFileSync(path.join(WEB_SRC, rel), 'utf8');
      for (const re of forbidden) {
        expect(src).not.toMatch(re);
      }
    }

    // garmentSilhouette.js is now 100% Three.js-free and React-free after pruning buildSilhouetteShell
    const silhouetteSrc = fs.readFileSync(path.join(WEB_SRC, 'lib/garmentSilhouette.js'), 'utf8');
    for (const re of forbidden.slice(0, 5)) {
      expect(silhouetteSrc).not.toMatch(re);
    }
  });

  test('Non-3D pages keep DressingRoom3D behind React.lazy without static GarmentMesh3D/AvatarMesh3D imports', () => {
    const pages = ['pages/AddItem.jsx', 'pages/Closet.jsx', 'pages/ItemDetail.jsx'];
    for (const rel of pages) {
      const src = fs.readFileSync(path.join(WEB_SRC, rel), 'utf8');
      expect(src).not.toMatch(/from\s+['"][^'"]*(?:GarmentMesh3D|AvatarMesh3D)['"]/);
      expect(src).toMatch(/lazy\(\(\)\s*=>\s*import\([^)]*DressingRoom3D/);
    }
  });

  test('Thin WebGL adapter modules expose small, cohesive interfaces', () => {
    const gmSrc = fs.readFileSync(path.join(WEB_SRC, 'components/GarmentMesh3D.jsx'), 'utf8');
    const amSrc = fs.readFileSync(path.join(WEB_SRC, 'components/AvatarMesh3D.jsx'), 'utf8');
    const gmExports = gmSrc.match(/^export\s+/gm) || [];
    const amExports = amSrc.match(/^export\s+/gm) || [];
    expect(gmExports.length).toBeLessThanOrEqual(4);
    expect(amExports.length).toBeLessThanOrEqual(2);
    expect(gmSrc).not.toMatch(/from\s+['"]\.\/AvatarMesh3D['"]/);
  });

  test('Pure seam smoke tests run without WebGL mocks', () => {
    expect(resolveGarmentSlot({ category: 'Top', name: 'White Cotton T-Shirt' })).toBe('top');
    expect(normalizeGarmentRole(null, 'Outerwear', 'Navy Wool Overcoat')).toBe('outerwear');
    expect(resolveBackSynthesisProfile({ garmentText: 'Striped Knit Sweater', rawSlot: 'top' }).isExplicitPattern).toBe(true);

    const xform = getAvatarMetricTransform({ isMale: true, height: 180 });
    expect(xform.scale).toHaveLength(3);
    expect(xform.position[1]).toBeGreaterThan(0);
    expect(getTorsoSlice(1.2, false).rx).toBeGreaterThan(0.1);
    expect(getLegSlice(0.5, true).r).toBeGreaterThan(0.04);

    // Works on a plain structural BufferGeometry duck-type (zero Three.js)
    const arr = new Float32Array([0.19, 0.14, 0.06]);
    const mockGeo = {
      attributes: {
        position: {
          array: arr,
          count: 1,
          needsUpdate: false,
        },
      },
    };
    retractCoveredAvatarSkin(mockGeo, { hasShoes: true, shoeKind: 'boot', shoeCollar: 0.25 }, true);
    expect(mockGeo.attributes.position.needsUpdate).toBe(true);
    expect(arr[0]).toBeLessThan(0.19);
    expect(arr[2]).toBeLessThan(0.06);

    expect(extractImageAlphaBounds({ width: 100, height: 80 })).toEqual({
      uMin: 0,
      uMax: 1,
      vMin: 0,
      vMax: 1,
      hasSleeves: true,
    });

    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'Black Zip-Up Hoodie' })).toBe(true);
    expect(isHoodedGarment({ rawSlot: 'top', garmentText: 'Crewneck Tee' })).toBe(false);
    expect(resolveNormalizedFootwearSpec(null)).toBeNull();
    const shoeSpec = resolveNormalizedFootwearSpec(
      { name: 'White Leather Sneakers', category: 'Shoes' },
      { garmentText: 'White Leather Sneakers' }
    );
    expect(shoeSpec.kind).toBe('sneaker');
  });

  test('Candidate 3 collapses footwear imports and deletes orphaned 3D stacks', () => {
    const deletedPaths = [
      'lib/footwearFit.js',
      'lib/garmentTemplatesCatalog.js',
      'lib/garmentTemplates.js',
      'components/dressing-room/DressingRoomView.jsx',
    ];
    for (const rel of deletedPaths) {
      expect(fs.existsSync(path.join(WEB_SRC, rel))).toBe(false);
    }

    for (const compRel of ['components/DressingRoom3D.jsx', 'components/GarmentMesh3D.jsx']) {
      const src = fs.readFileSync(path.join(WEB_SRC, compRel), 'utf8');
      expect(src).not.toMatch(/from\s+['"][^'"]*footwear(?:Builder3D|SurfaceSynth|Fit)['"]/);
      expect(src).not.toMatch(/from\s+['"][^'"]*garmentTemplatesCatalog['"]/);
      expect(src).toMatch(/from\s+['"]@\/lib\/footwearFitting['"]/);
    }
  });
});
