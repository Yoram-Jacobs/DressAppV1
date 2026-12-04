import {
  resolveBeltSpec,
  extractBeltPhotoLayout,
  createRealisticBeltGeometry,
} from '@/lib/beltBuilder3D';
import { DEFAULT_TORSO_FEMALE, DEFAULT_TORSO_MALE } from '@/lib/garmentBuilder3D';

function getTorsoSlice(y, isMale) {
  const arr = isMale ? DEFAULT_TORSO_MALE : DEFAULT_TORSO_FEMALE;
  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i], b = arr[i + 1];
    if ((y <= a.y && y >= b.y) || (y >= a.y && y <= b.y)) {
      const t = (y - a.y) / (b.y - a.y || 1);
      return {
        rx: a.rx + (b.rx - a.rx) * t,
        cz: a.cz + (b.cz - a.cz) * t,
        rz: a.rz + (b.rz - a.rz) * t,
        rzFront: (a.rzFront || a.rz) + ((b.rzFront || b.rz) - (a.rzFront || a.rz)) * t,
        rzBack: (a.rzBack || a.rz) + ((b.rzBack || b.rz) - (a.rzBack || a.rz)) * t,
      };
    }
  }
  return arr[0];
}

describe('3D Belt & Metallic Buckle Builder', () => {
  test('extractBeltPhotoLayout isolates dark leather strap color from coiled bright silver buckle glare', () => {
    const w = 40;
    const h = 40;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        // Transparent center hole of a coiled belt
        if (x > 10 && x < 28 && y > 10 && y < 28) {
          rgba[i + 3] = 0;
        } else if (x <= 8 && y >= 12 && y <= 28) {
          // Bright metallic silver buckle cluster on the left side of the photo
          rgba[i] = 218;
          rgba[i + 1] = 222;
          rgba[i + 2] = 228;
          rgba[i + 3] = 255;
        } else {
          // Black leather coil pixels
          rgba[i] = 24;
          rgba[i + 1] = 25;
          rgba[i + 2] = 28;
          rgba[i + 3] = 255;
        }
      }
    }

    const layout = extractBeltPhotoLayout(rgba, w, h, '#999999', 'Black Stitched Leather Belt');
    const r = parseInt(layout.strapHex.slice(1, 3), 16);
    const g = parseInt(layout.strapHex.slice(3, 5), 16);
    const b = parseInt(layout.strapHex.slice(5, 7), 16);
    expect(Math.max(r, g, b)).toBeLessThan(55); // Remains rich dark black, never smeared gray
    expect(layout.hardwareTone).toBe('silver');

    const goldSpec = resolveBeltSpec(null, 'Cognac Brown Leather Belt with Gold Brass Buckle');
    expect(goldSpec.explicitTone).toBe('gold');
    expect(goldSpec.isStitched).toBe(true);
  });

  test('createRealisticBeltGeometry separates strap (Group 0) from localized center-front rigid buckle (Group 1)', () => {
    const beltGeo = createRealisticBeltGeometry({
      isMale: true,
      hasBottom: true,
      getTorsoSlice,
      garmentText: 'Black Stitched Leather Belt',
    });

    expect(beltGeo.groups.length).toBe(2);
    const gStrap = beltGeo.groups[0];
    const gBuckle = beltGeo.groups[1];
    expect(gStrap.materialIndex).toBe(0);
    expect(gBuckle.materialIndex).toBe(1);
    expect(gStrap.count).toBeGreaterThan(200);
    expect(gBuckle.count).toBeGreaterThan(60);

    const pos = beltGeo.attributes.position;
    const weights = beltGeo.attributes.deformWeight;
    const idx = beltGeo.index;

    // Verify Group 1 (metal buckle) is strictly localized to center-front (|x| < 0.030m), NEVER stretched across torso width
    let buckleMaxX = 0;
    let buckleMinZ = Infinity;
    for (let k = gBuckle.start; k < gBuckle.start + gBuckle.count; k++) {
      const vi = idx.getX(k);
      buckleMaxX = Math.max(buckleMaxX, Math.abs(pos.getX(vi)));
      buckleMinZ = Math.min(buckleMinZ, pos.getZ(vi));
      expect(weights.getX(vi)).toBe(0.0);
    }
    expect(buckleMaxX).toBeLessThan(0.032);
    expect(buckleMinZ).toBeGreaterThan(0.12);

    // Verify Group 0 (360 deg leather strap + tail + keeper) wraps full waist cleanly with deformWeight = 1.0
    let strapMaxX = 0;
    let strapMinZ = Infinity;
    for (let k = gStrap.start; k < gStrap.start + gStrap.count; k++) {
      const vi = idx.getX(k);
      strapMaxX = Math.max(strapMaxX, Math.abs(pos.getX(vi)));
      strapMinZ = Math.min(strapMinZ, pos.getZ(vi));
      expect(weights.getX(vi)).toBe(1.0);
    }
    expect(strapMaxX).toBeGreaterThan(0.14);
    expect(strapMinZ).toBeLessThan(-0.07);
  });

  test('supports oval and plaque buckle styles plus sash without metallic hardware', () => {
    const ovalGeo = createRealisticBeltGeometry({ isMale: false, getTorsoSlice, garmentText: 'Oval Brass Buckle Belt' });
    const sashGeo = createRealisticBeltGeometry({ isMale: false, getTorsoSlice, garmentText: 'Black Silk Tie Sash Belt' });

    expect(ovalGeo.userData.buckleStyle).toBe('oval');
    expect(ovalGeo.groups[1].count).toBeGreaterThan(100);

    expect(sashGeo.userData.buckleStyle).toBe('sash');
    expect(sashGeo.groups[1].count).toBe(0);
    expect(sashGeo.groups[0].count).toBeGreaterThan(200);
  });
});
