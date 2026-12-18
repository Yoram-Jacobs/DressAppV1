import {
  analyzeFootwearCutout,
  detectFootwear2DOrientation,
} from '../closetGarmentFitter';
import { ONBOARDING_DATASET_BY_ID } from '../onboardingDataset';

function makeImageBuffer(w, h, paintPixel) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const alpha = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = paintPixel(x, y, w, h);
      const idx = y * w + x;
      const o = idx * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = a;
      alpha[idx] = a;
    }
  }
  return { rgba, alpha };
}

/**
 * Builds a synthetic top-down sneaker cutout (`toeUp=true` has toes at top & dark ankle collar at bottom;
 * `toeUp=false` has dark ankle collar at top & toes at bottom).
 */
function makeTopDownSneakerCutout({
  w = 240,
  h = 260,
  toeUp = true,
  paired = true,
} = {}) {
  return makeImageBuffer(w, h, (x, y) => {
    const ny = y / h;
    if (ny < 0.02 || ny > 0.98) return [0, 0, 0, 0];

    let cx;
    let maxHw;
    if (paired) {
      const inLeft = x >= 10 && x <= 108;
      const inRight = x >= 132 && x <= 230;
      if (!inLeft && !inRight) return [0, 0, 0, 0];
      cx = inLeft ? 59 : 181;
      maxHw = 44;
    } else {
      cx = w * 0.5;
      maxHw = w * 0.40;
    }

    const boxNy = (ny - 0.02) / 0.96;
    const fracFromHeel = toeUp ? 1 - boxNy : boxNy;

    let hw;
    if (fracFromHeel < 0.14) {
      hw = maxHw * 0.80 * Math.sqrt(Math.max(0.08, fracFromHeel / 0.14));
    } else if (fracFromHeel > 0.84) {
      hw = maxHw * 1.02 * Math.sqrt(Math.max(0.08, (1 - fracFromHeel) / 0.16));
    } else {
      const tMid = (fracFromHeel - 0.14) / 0.70;
      hw = maxHw * (0.80 + 0.22 * Math.sin(tMid * Math.PI * 0.65));
    }

    const dx = x - cx;
    if (Math.abs(dx) > hw) return [0, 0, 0, 0];

    // Recessed dark ankle collar cavity near heel end [0.09..0.33]
    if (fracFromHeel >= 0.09 && fracFromHeel <= 0.33 && Math.abs(dx) < hw * 0.56) {
      return [22, 26, 36, 255];
    }
    // White sneaker upper + toe cap
    return [244, 245, 248, 255];
  });
}

describe('detectFootwear2DOrientation — 2D Outfit Canvas shoe orientation', () => {
  test('detects toeUp upside-down sneaker pair and requests 180-deg flip + left/right swap', () => {
    const w = 240;
    const h = 260;
    const { rgba, alpha } = makeTopDownSneakerCutout({ w, h, toeUp: true, paired: true });
    const shoeAnalysis = analyzeFootwearCutout(alpha, w, h);
    expect(shoeAnalysis.isPaired).toBe(true);

    const orientation = detectFootwear2DOrientation(rgba, w, h, shoeAnalysis, {
      sub_category: 'sneakers',
    });
    expect(orientation.flipLeft180).toBe(true);
    expect(orientation.flipRight180).toBe(true);
    expect(orientation.swapPair).toBe(true);
    expect(orientation.flipSingle180).toBe(false);
  });

  test('keeps right-side-up top-down sneaker pair unflipped', () => {
    const w = 240;
    const h = 260;
    const { rgba, alpha } = makeTopDownSneakerCutout({ w, h, toeUp: false, paired: true });
    const shoeAnalysis = analyzeFootwearCutout(alpha, w, h);
    expect(shoeAnalysis.isPaired).toBe(true);

    const orientation = detectFootwear2DOrientation(rgba, w, h, shoeAnalysis, {
      sub_category: 'sneakers',
    });
    expect(orientation.flipLeft180).toBe(false);
    expect(orientation.flipRight180).toBe(false);
    expect(orientation.swapPair).toBe(false);
    expect(orientation.flipSingle180).toBe(false);
  });

  test('detects single upside-down top-down sneaker and sets flipSingle180=true', () => {
    const w = 120;
    const h = 260;
    const { rgba, alpha } = makeTopDownSneakerCutout({ w, h, toeUp: true, paired: false });
    const shoeAnalysis = analyzeFootwearCutout(alpha, w, h);
    expect(shoeAnalysis.isPaired).toBe(false);

    const orientation = detectFootwear2DOrientation(rgba, w, h, shoeAnalysis, {
      sub_category: 'sneakers',
    });
    expect(orientation.flipSingle180).toBe(true);
    expect(orientation.swapPair).toBe(false);
  });

  test('does not flip horizontal side-view sneaker cutouts', () => {
    const w = 320;
    const h = 160;
    const { rgba, alpha } = makeImageBuffer(w, h, (x, y) => {
      const nx = x / w;
      const ny = y / h;
      if (nx < 0.05 || nx > 0.95 || ny > 0.90) return [0, 0, 0, 0];
      const topNy = nx < 0.45 ? 0.56 : 0.16;
      if (ny < topNy) return [0, 0, 0, 0];
      return [240, 242, 246, 255];
    });
    const shoeAnalysis = analyzeFootwearCutout(alpha, w, h);
    expect(shoeAnalysis.isPaired).toBe(false);

    const orientation = detectFootwear2DOrientation(rgba, w, h, shoeAnalysis, {
      sub_category: 'sneakers',
    });
    expect(orientation.flipSingle180).toBe(false);
    expect(orientation.swapPair).toBe(false);
  });

  test('does not flip upright tall boots with wider calf shaft at top and solid sole at bottom', () => {
    const w = 240;
    const h = 300;
    const { rgba, alpha } = makeImageBuffer(w, h, (x, y) => {
      const ny = y / h;
      if (ny < 0.02 || ny > 0.98) return [0, 0, 0, 0];
      const inLeft = x >= 14 && x <= 106;
      const inRight = x >= 134 && x <= 226;
      if (!inLeft && !inRight) return [0, 0, 0, 0];
      const cx = inLeft ? 60 : 180;
      // Wider cuff/shaft near top (ny=0..0.35), narrower vamp near bottom (ny=0.65..1.0)
      const hw = ny < 0.45 ? 38 : 26;
      if (Math.abs(x - cx) > hw) return [0, 0, 0, 0];
      // Uniform dark leather shaft & solid sole (no lower overhead collar cavity)
      return ny > 0.85 ? [30, 24, 22, 255] : [48, 36, 30, 255];
    });
    const shoeAnalysis = analyzeFootwearCutout(alpha, w, h);
    expect(shoeAnalysis.isPaired).toBe(true);

    const orientation = detectFootwear2DOrientation(rgba, w, h, shoeAnalysis, {
      sub_category: 'boots',
    });
    expect(orientation.flipLeft180).toBe(false);
    expect(orientation.flipRight180).toBe(false);
    expect(orientation.swapPair).toBe(false);
  });

  test('onboarding w_sneakers_white_navy uses cache-busted ?v=nb2 right-side-up catalog and overlay assets', () => {
    const entry = ONBOARDING_DATASET_BY_ID.w_sneakers_white_navy;
    expect(entry).toBeTruthy();
    expect(entry.image_url).toBe('/assets/onboarding/w_sneakers_white_navy_cutout.png?v=nb2');
    expect(entry.avatar_overlay_url).toBe('/assets/onboarding/w_sneakers_white_navy.png?v=nb2');
  });
});
