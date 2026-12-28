import React from 'react';
import { render, screen, act } from '@testing-library/react';

jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: null }),
}));
jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/', search: '', hash: '' }),
  useNavigate: () => jest.fn(),
}), { virtual: true });

import { detectNecklineStyleFromText } from '../necklineClassifier';
import { detectNecklineStyle } from '../garmentClassifier';
import {
  extractApparelSilhouetteProfile,
  resolveGarmentLength,
} from '../garmentLengthProfile';
import { createRealisticDressGeometry } from '../garmentBuilder3D';
import { synthesizeBackFabricCanvas } from '../fabricPixelSynth';
import { applyAvatarMorphsToGeometry } from '../avatarMorphField';
import { resolveShellFit } from '../anatomicalGarmentGeometry';
import { generateDescriptiveOutfitTitle } from '../outfitLocalization';
import {
  canonicalSubCategoryKey,
  canonicalCategoryForSubCategory,
  labelForSubCategory,
} from '@dressapp/api-client';
import { FittedGarmentLayer } from '../../components/AvatarViewer2D';
import { getDefaultAvatarAnatomy } from '../../components/DynamicAvatar';
import {
  detectDualThinStraps2D,
  getGarmentAnatomicalEnvelope,
} from '../closetGarmentFitter';

function makeWideBallGownMask(nx = 64, ny = 96) {
  const runsByRow = [];
  for (let y = 0; y <= ny; y++) {
    if (y < 2 || y > ny - 2) {
      runsByRow.push([]);
      continue;
    }
    const v = (y - 2) / (ny - 4);
    let halfW;
    if (v < 0.08) {
      // Off-the-shoulder embellished bodice with slight sweetheart center dip
      halfW = nx * 0.16;
    } else if (v < 0.24) {
      // Fitted bust tapering slightly toward waist
      const t = (v - 0.08) / 0.16;
      halfW = nx * (0.14 - 0.05 * t);
    } else {
      // Dramatic billowing ball-gown skirt flaring to nearly full canvas width
      const t = (v - 0.24) / 0.76;
      halfW = nx * (0.09 + 0.37 * Math.pow(t, 0.85));
    }
    const cx = nx * 0.5;
    const x0 = Math.max(0, Math.round(cx - halfW));
    const x1 = Math.min(nx, Math.round(cx + halfW));
    if (v < 0.05) {
      // Carve a genuine sweetheart V-dip at top center
      const dipHalf = Math.round(nx * 0.045);
      runsByRow.push([
        [x0, Math.max(x0, Math.round(cx - dipHalf))],
        [Math.min(x1, Math.round(cx + dipHalf)), x1],
      ]);
    } else {
      runsByRow.push([[x0, x1]]);
    }
  }
  return { nx, ny, runsByRow };
}

function measureRadiusRangeInYBand(geo, yMin, yMax) {
  const pos = geo.attributes.position;
  let maxX = 0;
  let maxZ = 0;
  let count = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y >= yMin && y <= yMax) {
      const x = Math.abs(pos.getX(i));
      const z = Math.abs(pos.getZ(i));
      if (x > maxX) maxX = x;
      if (z > maxZ) maxZ = z;
      count++;
    }
  }
  return { maxX, maxZ, count };
}

describe('Dress taxonomy, necklines, silhouettes & 3D->2D persistence', () => {
  test('canonicalSubCategoryKey classifies ball gowns & full dress cut matrix', () => {
    expect(canonicalSubCategoryKey('Ball Gown')).toBe('ball_gowns');
    expect(canonicalSubCategoryKey('ballgown')).toBe('ball_gowns');
    expect(canonicalSubCategoryKey('Mermaid Dress')).toBe('mermaid_dresses');
    expect(canonicalSubCategoryKey('A-Line Dress')).toBe('a_line_dresses');
    expect(canonicalSubCategoryKey('Fit & Flare Dress')).toBe('fit_and_flare_dresses');
    expect(canonicalSubCategoryKey('Empire Dress')).toBe('empire_dresses');
    expect(canonicalSubCategoryKey('Bodycon Dress')).toBe('bodycon_dresses');
    expect(canonicalSubCategoryKey('Sheath Dress')).toBe('sheath_dresses');
    expect(canonicalSubCategoryKey('Shirt Dress')).toBe('shirt_dresses');
    expect(canonicalSubCategoryKey('Slip Dress')).toBe('slip_dresses');
    expect(canonicalSubCategoryKey('Cocktail Dress')).toBe('cocktail_dresses');
    expect(canonicalCategoryForSubCategory('Ball Gown')).toBe('Full Body');
    expect(labelForSubCategory('ball_gowns', (k, opts) => opts?.defaultValue || k)).toBe('Ball Gowns');
  });

  test('sweetheart & off-shoulder are never collapsed into strapless', () => {
    expect(detectNecklineStyleFromText('A stunning burgundy ball gown with sweetheart bodice')).toBe('sweetheart');
    expect(detectNecklineStyleFromText('Off-the-shoulder embellished satin gown')).toBe('off_shoulder');
    expect(detectNecklineStyleFromText('strapless bandeau tube dress')).toBe('strapless');
    expect(
      detectNecklineStyle({
        garmentText: 'Burgundy Embellished Satin Gown',
        garment: { garment_anatomy: { neckline: 'sweetheart' } },
      })
    ).toBe('sweetheart');
    expect(
      detectNecklineStyle({
        garmentText: 'Off shoulder silk dress',
        garment: { garment_anatomy: { neckline: 'off_shoulder' } },
      })
    ).toBe('off_shoulder');
  });

  test('wide ball gown cutout keeps bodice shoulder width, ballgown shape & floor length', () => {
    const shellMask = makeWideBallGownMask(64, 96);
    const garment = {
      title: 'Burgundy Embellished Satin Gown',
      caption: 'A stunning burgundy ball gown featuring an embellished sweetheart bodice and flowing satin skirt.',
      sub_category: 'Midi Dresses',
      item_type: 'Midi dress',
    };
    const profile = extractApparelSilhouetteProfile({
      shellMask,
      aspect: 0.72,
      rawSlot: 'dress',
      isSkirt: false,
      garment,
      garmentText: `${garment.title} ${garment.caption}`,
    });

    expect(profile.skirtShape).toBe('ballgown');
    expect(profile.necklineFromMask).not.toBe('strapless');
    // Bodice shoulder width must NOT be inflated to the wide skirt width
    expect(profile.shoulderTrunkW).toBeLessThan(30);

    const len = resolveGarmentLength({
      garment,
      garmentText: `${garment.title} ${garment.caption}`,
      slot: 'dress',
      shellMask,
      silhouetteProfile: profile,
      aspect: 0.72,
      isMale: false,
    });
    expect(len.lengthType).toBe('maxi_dress');
    expect(len.yBottom).toBeLessThanOrEqual(0.13);
  });

  test('2D dress envelope distinguishes ball gowns, off-shoulder, bodycon & mini', () => {
    const g = getDefaultAvatarAnatomy('female');
    const ballGownEnv = getGarmentAnatomicalEnvelope(
      {
        title: 'Burgundy Embellished Satin Gown',
        caption: 'A stunning burgundy ball gown featuring an embellished sweetheart bodice.',
      },
      'dress',
      'female'
    );
    expect(ballGownEnv.isStrapless).toBe(false);
    expect(ballGownEnv.yTop0).toBeLessThan(g.yShoulders);
    expect(ballGownEnv.yBot0).toBeGreaterThanOrEqual(g.yAnkles + 2);
    expect(ballGownEnv.flareExtra).toBeGreaterThanOrEqual(24);

    const offShEnv = getGarmentAnatomicalEnvelope(
      { title: 'Off-shoulder midi dress', sub_category: 'Midi Dresses' },
      'dress',
      'female'
    );
    expect(offShEnv.isStrapless).toBe(false);
    expect(offShEnv.yTop0).toBeLessThan(g.yChest - 10);

    const bodyconEnv = getGarmentAnatomicalEnvelope(
      { title: 'Black bodycon dress' },
      'dress',
      'female'
    );
    expect(bodyconEnv.flareExtra).toBeLessThanOrEqual(3);
  });

  test('3D createRealisticDressGeometry builds distinct ballgown, aline, empire, mermaid & bodycon cuts', () => {
    const shellMask = makeWideBallGownMask(64, 96);
    const ballGown = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Burgundy Embellished Satin Gown A stunning burgundy ball gown featuring an embellished sweetheart bodice and flowing satin skirt',
      garment: {
        title: 'Burgundy Embellished Satin Gown',
        caption: 'A stunning burgundy ball gown featuring an embellished sweetheart bodice and flowing satin skirt.',
        sub_category: 'Midi Dresses',
        item_type: 'Midi dress',
      },
      shellMask,
      aspect: 0.72,
    });
    expect(ballGown.userData.silhouetteShape).toBe('ballgown');
    expect(ballGown.userData.neckline).toBe('sweetheart');
    expect(ballGown.userData.yBottom).toBeLessThanOrEqual(0.13);

    const bodycon = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black tight bodycon midi dress',
      silhouetteShape: 'bodycon',
      yBottom: 0.38,
    });
    const aline = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Blue A-line midi dress',
      silhouetteShape: 'aline',
      yBottom: 0.36,
    });
    const empire = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Cream empire waist maxi dress',
      silhouetteShape: 'empire',
      yBottom: 0.12,
    });
    const mermaid = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Emerald mermaid evening gown',
      silhouetteShape: 'mermaid',
      yBottom: 0.08,
    });

    const bgHem = measureRadiusRangeInYBand(ballGown, 0.05, 0.25);
    const bgHip = measureRadiusRangeInYBand(ballGown, 0.80, 0.92);
    const bcHem = measureRadiusRangeInYBand(bodycon, 0.36, 0.48);
    const alHem = measureRadiusRangeInYBand(aline, 0.34, 0.48);
    const emWaist = measureRadiusRangeInYBand(empire, 0.95, 1.08);
    const mmThigh = measureRadiusRangeInYBand(mermaid, 0.56, 0.68);
    const mmHem = measureRadiusRangeInYBand(mermaid, 0.06, 0.20);

    // Ball gown flares dramatically in BOTH X and Z from waist to floor
    expect(bgHem.maxX).toBeGreaterThan(bcHem.maxX * 1.8);
    expect(bgHem.maxZ).toBeGreaterThan(bcHem.maxZ * 1.6);
    expect(bgHip.maxX).toBeGreaterThan(0.20);
    // A-line wider than bodycon
    expect(alHem.maxX).toBeGreaterThan(bcHem.maxX * 1.18);
    // Empire releases gently from under-bust (wider waist than tight bodycon)
    expect(emWaist.maxX).toBeGreaterThan(0.14);
    // Mermaid hugs mid-thigh then flares sharply near floor
    expect(mmHem.maxX).toBeGreaterThan(mmThigh.maxX * 1.35);

    // Verify sweetheart neckline carves genuine center cleavage dip vs side bust peak
    const pos = ballGown.attributes.position;
    let centerTopY = -Infinity;
    let peakTopY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const y = pos.getY(i);
      const absX = Math.abs(pos.getX(i));
      if (z > 0.02 && y > 1.25) {
        if (absX < 0.02 && y > centerTopY) centerTopY = y;
        if (absX >= 0.05 && absX <= 0.11 && y > peakTopY) peakTopY = y;
      }
    }
    expect(peakTopY).toBeGreaterThan(centerTopY + 0.025);
  });

  test('exact production Burgundy Embellished Satin Gown: non-strapless, thin straps, sweetheart cleavage, monotonic floor A-line & formal evening title', () => {
    const prodGown = {
      title: 'Burgundy Embellished Satin Gown',
      caption: 'A stunning burgundy ball gown featuring an embellished sweetheart bodice and flowing satin skirt.',
      category: 'Full Body',
      sub_category: 'Ball\u00a0Dresses',
      item_type: 'Ball Gown',
      dress_code: 'formal',
      color: 'Burgundy',
      fit: 'flared',
      garment_anatomy: {
        hem_landmark: 'floor',
        sleeve_length: 'cap',
        neckline: 'sweetheart',
        silhouette_shape: 'flared',
        has_front_opening: false,
        side_slits: 'none',
      },
    };
    const garmentText = `${prodGown.title} ${prodGown.caption} ${prodGown.sub_category} ${prodGown.item_type}`;
    const shellMask = makeWideBallGownMask(64, 96);

    const shellFit = resolveShellFit({
      rawSlot: 'dress',
      garmentText,
      isMale: false,
      garment: prodGown,
      aspect: 0.72,
      shellMask,
    });
    expect(shellFit.isStrapless).toBe(false);
    expect(shellFit.yTop).toBeGreaterThan(1.40);

    const geo = createRealisticDressGeometry({
      isMale: false,
      garmentText,
      garment: prodGown,
      shellMask,
      aspect: 0.72,
      yBottom: shellFit.yBottom,
    });
    expect(geo.userData.silhouetteShape).toBe('ballgown');
    expect(geo.userData.neckline).toBe('sweetheart');
    expect(geo.userData.hasStraps).toBe(true);
    expect(geo.userData.yBottom).toBeLessThanOrEqual(0.03);

    // Sweeping monotonic wide A-line below waist (NO bottle curve-in!)
    const bgHip = measureRadiusRangeInYBand(geo, 0.78, 0.90);
    const bgCalf = measureRadiusRangeInYBand(geo, 0.30, 0.42);
    const bgHem = measureRadiusRangeInYBand(geo, 0.01, 0.10);
    expect(bgHem.maxX).toBeGreaterThanOrEqual(0.44);
    expect(bgCalf.maxX).toBeGreaterThanOrEqual(bgHip.maxX);
    expect(bgHem.maxX).toBeGreaterThanOrEqual(bgCalf.maxX);

    // Sweetheart cleavage dip & shoulder straps reaching >= 1.40
    const pos = geo.attributes.position;
    let centerTopY = -Infinity;
    let peakTopY = -Infinity;
    let maxStrapY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.abs(pos.getX(i));
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z > 0.02 && y > 1.18 && y < 1.38) {
        if (x < 0.025 && y > centerTopY) centerTopY = y;
        if (x >= 0.05 && x <= 0.11 && y > peakTopY) peakTopY = y;
      }
      if (x >= 0.08 && x <= 0.15 && y > maxStrapY) maxStrapY = y;
    }
    expect(peakTopY).toBeGreaterThan(centerTopY + 0.055);
    expect(maxStrapY).toBeGreaterThanOrEqual(1.40);

    // Outfit title must be Formal Evening, NEVER Casual / Daily Hangout
    const title = generateDescriptiveOutfitTitle(
      [prodGown, { title: 'Classic Black Closed-Toe Court Heels', item_type: 'Court Heels', color: 'Black' }],
      (_k, opts) => opts?.defaultValue || _k
    );
    expect(title).toMatch(/Formal/i);
    expect(title).toMatch(/Evening/i);
    expect(title).not.toMatch(/Casual|Hangout/i);
  });

  test('FittedGarmentLayer renders direct sibling canvas (no foreignObject) and reacts to redrawTick', () => {
    const liveAnatomy = getDefaultAvatarAnatomy('female');
    const garment = {
      id: 'gown-1',
      url: 'https://example.com/burgundy-gown.png',
      title: 'Burgundy Embellished Satin Gown',
    };
    const { container, rerender } = render(
      <FittedGarmentLayer
        garment={garment}
        avatarFit={{
          fitted_to_default_avatar: true,
          default_sex: 'female',
          fit_mode: 'photo_contour',
          default_viewbox: { x: 40, y: 80, width: 120, height: 340 },
        }}
        liveAnatomy={liveAnatomy}
        roleKey="dress"
        altText="Burgundy gown"
        redrawTick={0}
      />
    );

    expect(screen.getByTestId('fitted-garment-layer-dress')).toBeTruthy();
    expect(container.querySelector('foreignObject')).toBeNull();
    expect(container.querySelector('canvas')).not.toBeNull();

    // Simulate returning from 3D modal (redrawTick increment + redraw event)
    act(() => {
      rerender(
        <FittedGarmentLayer
          garment={garment}
          avatarFit={{
            fitted_to_default_avatar: true,
            default_sex: 'female',
            fit_mode: 'photo_contour',
            default_viewbox: { x: 40, y: 80, width: 120, height: 340 },
          }}
          liveAnatomy={liveAnatomy}
          roleKey="dress"
          altText="Burgundy gown"
          redrawTick={1}
        />
      );
      window.dispatchEvent(new CustomEvent('dressapp:redraw2d'));
    });

    expect(screen.getByTestId('fitted-garment-layer-dress')).toBeTruthy();
    expect(container.querySelector('canvas')).not.toBeNull();
  });

  test('embellished satin ball gown with cap sleeves builds wide flush straps, open V-back, fitted bodice UVs, dome bell skirt & smooth 2D waist', () => {
    const shellMask = makeWideBallGownMask(64, 96);
    const gownItem = {
      title: 'Burgundy Embellished Satin Gown',
      category: 'Dress',
      garment_anatomy: {
        sleeve_length: 'cap',
        neckline: 'sweetheart',
      },
    };
    const geo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Burgundy Embellished Satin Gown',
      garment: gownItem,
      shellMask,
      aspect: 0.72,
    });
    expect(geo.userData.silhouetteShape).toBe('ballgown');
    expect(geo.userData.neckline).toBe('sweetheart');
    expect(geo.userData.hasStraps).toBe(true);
    expect(geo.userData.yBottom).toBeLessThanOrEqual(0.03);

    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    // 1. Open V-shaped back dips cleanly below the outer back shoulder strap anchors
    let backCenterTopY = -Infinity;
    let backSideTopY = -Infinity;
    // 2. Wide embellished shoulder straps sit flush on shoulder crest (~1.40..1.425) with wide cap width >= 0.04m
    let strapMaxY = -Infinity;
    let strapMinX = Infinity;
    let strapMaxX = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const absX = Math.abs(x);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z < -0.02 && y > 1.15 && y < 1.395) {
        if (absX < 0.02 && y > backCenterTopY) backCenterTopY = y;
        if (absX >= 0.08 && absX <= 0.14 && y > backSideTopY) backSideTopY = y;
      }
      if (y >= 1.385 && x >= 0.08 && x <= 0.19) {
        if (y > strapMaxY) strapMaxY = y;
        if (x < strapMinX) strapMinX = x;
        if (x > strapMaxX) strapMaxX = x;
      }
    }
    expect(backSideTopY - backCenterTopY).toBeGreaterThanOrEqual(0.075);
    expect(strapMaxY).toBeGreaterThanOrEqual(1.40);
    expect(strapMaxY).toBeLessThanOrEqual(1.425);
    expect(strapMaxX - strapMinX).toBeGreaterThanOrEqual(0.04);

    // 3. Fitted upper bodice front UVs stay cleanly inside the photo's narrow bodice mask (never smeared to [0.04..0.96])
    const torsoN = 35 * 41;
    let maxChestU = 0;
    let minChestU = 1;
    for (let i = 0; i < torsoN; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z > 0.02 && y >= 1.08 && y <= 1.26) {
        maxChestU = Math.max(maxChestU, uv.getX(i));
        minChestU = Math.min(minChestU, uv.getX(i));
      }
    }
    expect(minChestU).toBeGreaterThanOrEqual(0.30);
    expect(maxChestU).toBeLessThanOrEqual(0.70);

    // 4. Dramatic 3D ballgown dome skirt flare in both X and Z from waist down
    const midThigh = measureRadiusRangeInYBand(geo, 0.56, 0.68);
    const hem = measureRadiusRangeInYBand(geo, 0.01, 0.10);
    expect(midThigh.maxX).toBeGreaterThanOrEqual(0.28);
    expect(hem.maxX).toBeGreaterThanOrEqual(0.47);
    expect(hem.maxZ).toBeGreaterThanOrEqual(0.38);

    // 5. 2D canvas fitter eliminates waist protrusions on flared-cap-sleeve + narrow-waist + wide-skirt gown
    const { fitClosetGarmentToDefaultAvatar } = require('../closetGarmentFitter');
    const W = 120;
    const H = 180;
    const srcAlpha = new Uint8ClampedArray(W * H * 4);
    const spanBySrcRow = new Float64Array(H);
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      let halfW;
      if (v < 0.15) {
        halfW = W * 0.28 * (0.65 + 0.35 * (v / 0.15));
      } else if (v < 0.30) {
        const t = (v - 0.15) / 0.15;
        halfW = W * (0.16 - 0.06 * t);
      } else {
        const t = (v - 0.30) / 0.70;
        halfW = W * (0.10 + 0.37 * Math.pow(t, 0.85));
      }
      const x0 = Math.max(0, Math.round(W * 0.5 - halfW));
      const x1 = Math.min(W - 1, Math.round(W * 0.5 + halfW));
      spanBySrcRow[y] = (x1 - x0 + 1) / W;
      for (let x = x0; x <= x1; x++) {
        const idx = (y * W + x) * 4;
        srcAlpha[idx] = 135;
        srcAlpha[idx + 1] = 18;
        srcAlpha[idx + 2] = 44;
        srcAlpha[idx + 3] = 255;
      }
    }

    const drawnSlices = [];
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origCreateEl = document.createElement.bind(document);
    const makeMockCtx = (c) => ({
      clearRect: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      bezierCurveTo: () => {},
      quadraticCurveTo: () => {},
      arc: () => {},
      rect: () => {},
      ellipse: () => {},
      clip: () => {},
      fill: () => {},
      stroke: () => {},
      fillRect: () => {},
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createImageData: (cw, ch) => ({ width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) }),
      putImageData: (id, px = 0, py = 0) => {
        if (!c.__buf || c.__buf.length !== c.width * c.height * 4) {
          c.__buf = new Uint8ClampedArray(c.width * c.height * 4);
        }
        const iw = id.width || c.width;
        const ih = id.height || c.height;
        for (let row = 0; row < ih; row++) {
          const dy = py + row;
          if (dy < 0 || dy >= c.height) continue;
          for (let col = 0; col < iw; col++) {
            const dx = px + col;
            if (dx < 0 || dx >= c.width) continue;
            const si = (row * iw + col) * 4;
            const di = (dy * c.width + dx) * 4;
            c.__buf[di] = id.data[si];
            c.__buf[di + 1] = id.data[si + 1];
            c.__buf[di + 2] = id.data[si + 2];
            c.__buf[di + 3] = id.data[si + 3];
          }
        }
      },
      getImageData: (gx = 0, gy = 0, gw, gh) => {
        const wOut = gw || c.width || W;
        const hOut = gh || c.height || H;
        const src = c.__buf || ((c.width === W && c.height === H) ? srcAlpha : null);
        const out = new Uint8ClampedArray(wOut * hOut * 4);
        if (src) {
          const swSrc = c.width || W;
          for (let row = 0; row < hOut; row++) {
            const sy = gy + row;
            if (sy < 0 || sy >= (c.height || H)) continue;
            for (let col = 0; col < wOut; col++) {
              const sx = gx + col;
              if (sx < 0 || sx >= swSrc) continue;
              const si = (sy * swSrc + sx) * 4;
              const di = (row * wOut + col) * 4;
              out[di] = src[si];
              out[di + 1] = src[si + 1];
              out[di + 2] = src[si + 2];
              out[di + 3] = src[si + 3];
            }
          }
        }
        return { width: wOut, height: hOut, data: out };
      },
      drawImage: (srcEl, a1, a2, a3, a4, a5, a6, a7, a8) => {
        if (a7 !== undefined) {
          drawnSlices.push({ sx: a1, sy: a2, sw: a3, sh: a4, dx: a5, dy: a6, dw: a7, dh: a8, canvas: c });
        }
        const sBuf = srcEl === fakeImg ? srcAlpha : srcEl?.__buf;
        if (sBuf && c.width > 0 && c.height > 0) {
          if (!c.__buf || c.__buf.length !== c.width * c.height * 4) {
            c.__buf = new Uint8ClampedArray(c.width * c.height * 4);
          }
          const srcW = srcEl.naturalWidth || srcEl.width || W;
          const srcH = srcEl.naturalHeight || srcEl.height || H;
          const sx = a3 !== undefined ? a1 : 0;
          const sy = a3 !== undefined ? a2 : 0;
          const sw = a7 !== undefined ? a3 : (a3 !== undefined ? srcW : srcW);
          const sh = a7 !== undefined ? a4 : (a3 !== undefined ? srcH : srcH);
          const dx0 = a7 !== undefined ? Math.round(a5) : Math.round(a1 || 0);
          const dy0 = a7 !== undefined ? Math.round(a6) : Math.round(a2 || 0);
          const dw = a7 !== undefined ? Math.round(a7) : Math.round(a3 || c.width);
          const dh = a7 !== undefined ? Math.round(a8) : Math.round(a4 || c.height);
          for (let row = 0; row < Math.max(1, dh); row++) {
            const dstY = dy0 + row;
            if (dstY < 0 || dstY >= c.height) continue;
            const sY = Math.max(0, Math.min(srcH - 1, Math.floor(sy + (row / Math.max(1, dh)) * sh)));
            for (let col = 0; col < Math.max(1, dw); col++) {
              const dstX = dx0 + col;
              if (dstX < 0 || dstX >= c.width) continue;
              const sX = Math.max(0, Math.min(srcW - 1, Math.floor(sx + (col / Math.max(1, dw)) * sw)));
              const si = (sY * srcW + sX) * 4;
              const di = (dstY * c.width + dstX) * 4;
              c.__buf[di] = sBuf[si];
              c.__buf[di + 1] = sBuf[si + 1];
              c.__buf[di + 2] = sBuf[si + 2];
              c.__buf[di + 3] = sBuf[si + 3];
            }
          }
        }
      },
    });
    HTMLCanvasElement.prototype.getContext = function getMock2dContext(type) {
      if (type === '2d') {
        return makeMockCtx(this);
      }
      return origGetContext ? origGetContext.call(this, type) : null;
    };
    const fakeImg = origCreateEl('canvas');
    fakeImg.width = W;
    fakeImg.height = H;
    fakeImg.naturalWidth = W;
    fakeImg.naturalHeight = H;

    try {
      const res2d = fitClosetGarmentToDefaultAvatar(
        { ...gownItem, id: 'gown-waist-test' },
        fakeImg,
        'dress',
        'female'
      );
      expect(res2d?.imageSource).toBeTruthy();
      const outSlices = drawnSlices.filter((d) => d.dh > 0 && d.sh > 0 && d.sh < H * 0.25);
      expect(outSlices.length).toBeGreaterThan(20);
      const gFemale = getDefaultAvatarAnatomy('female');
      // Group left+right half-draws per slice Y and compute true rendered opaque span in SVG units
      const byRow = new Map();
      for (const s of outSlices) {
        const ySvg = s.dy / 3;
        const key = Math.round(ySvg * 2);
        const cur = byRow.get(key) || { ySvg, fullW: 0, sy: s.sy };
        cur.fullW += s.dw / 3;
        byRow.set(key, cur);
      }
      const rows = Array.from(byRow.values()).sort((a, b) => a.ySvg - b.ySvg);
      const spanAtSvgY = (targetY) => {
        let best = rows[0];
        for (const r of rows) {
          if (Math.abs(r.ySvg - targetY) < Math.abs(best.ySvg - targetY)) best = r;
        }
        const srcRow = Math.max(0, Math.min(H - 1, Math.round(best.sy)));
        return best.fullW * spanBySrcRow[srcRow];
      };
      const wAboveWaist = spanAtSvgY(gFemale.yWaist - 10);
      const wAtWaist = spanAtSvgY(gFemale.yWaist);
      const wAtHip = spanAtSvgY(gFemale.yHip);
      const wMidHip = spanAtSvgY(gFemale.yWaist + 22);
      const wCalf = spanAtSvgY(gFemale.yKnees + 10);
      // Waist never spikes wider than the skirt below it and transitions monotonically without cliffs
      expect(wAtWaist).toBeLessThanOrEqual(wCalf + 2);
      expect(wMidHip).toBeGreaterThanOrEqual(wAtWaist - 2);
      expect(wAtWaist).toBeLessThanOrEqual(wAboveWaist + 22);
      // Hips stay covered by the dress skirt (underwear never pokes out past the skirt sides)
      expect(wAtHip).toBeGreaterThanOrEqual(2 * gFemale.wHip);

      // Fine ~2px vertical strips prevent discrete slice-boundary sawtooth spikes around the waist
      const waistRows = rows.filter((r) => r.ySvg >= gFemale.yWaist - 18 && r.ySvg <= gFemale.yHip + 18);
      expect(waistRows.length).toBeGreaterThan(20);
      let maxJump = 0;
      for (let i = 1; i < waistRows.length; i++) {
        const wPrev = spanAtSvgY(waistRows[i - 1].ySvg);
        const wCur = spanAtSvgY(waistRows[i].ySvg);
        const jump = Math.abs(wCur - wPrev);
        if (jump > maxJump) maxJump = jump;
      }
      expect(maxJump).toBeLessThan(3.5);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
    }
  });

  test('3D wide embellished shoulder straps hug the shoulder joint and off-center ball gown preserves embroidered bodice UVs', () => {
    const { extractTopPhotoUvLayout } = require('../fabricPixelSynth');
    // Build synthetic 120x160 off-center narrow-bodice + wide billowing skirt RGBA photo
    const W = 120;
    const H = 160;
    const rgba = new Uint8ClampedArray(W * H * 4);
    const nx = 64;
    const ny = 96;
    const runsByRow = [];
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      if (v < 0.03 || v > 0.98) continue;
      const cx = v < 0.30 ? W * 0.40 : W * (0.40 + 0.12 * ((v - 0.30) / 0.70));
      let halfW;
      if (v < 0.10) {
        halfW = W * 0.14;
      } else if (v < 0.28) {
        halfW = W * (0.14 - 0.05 * ((v - 0.10) / 0.18));
      } else {
        halfW = W * (0.09 + 0.35 * Math.pow((v - 0.28) / 0.72, 0.85));
      }
      const x0 = Math.max(0, Math.round(cx - halfW));
      const x1 = Math.min(W - 1, Math.round(cx + halfW));
      for (let x = x0; x <= x1; x++) {
        const o = (y * W + x) * 4;
        rgba[o] = v < 0.28 ? 85 : 155;
        rgba[o + 1] = v < 0.28 ? 12 : 20;
        rgba[o + 2] = v < 0.28 ? 28 : 48;
        rgba[o + 3] = 255;
      }
    }
    for (let r = 0; r <= ny; r++) {
      const v = r / ny;
      if (v < 0.03 || v > 0.98) {
        runsByRow.push([]);
        continue;
      }
      const cx = v < 0.30 ? nx * 0.40 : nx * (0.40 + 0.12 * ((v - 0.30) / 0.70));
      let halfW;
      if (v < 0.10) {
        halfW = nx * 0.14;
      } else if (v < 0.28) {
        halfW = nx * (0.14 - 0.05 * ((v - 0.10) / 0.18));
      } else {
        halfW = nx * (0.09 + 0.35 * Math.pow((v - 0.28) / 0.72, 0.85));
      }
      runsByRow.push([[Math.max(0, Math.round(cx - halfW)), Math.min(nx, Math.round(cx + halfW))]]);
    }
    const topUvLayout = extractTopPhotoUvLayout(rgba, W, H);
    expect(topUvLayout).toBeTruthy();
    expect(topUvLayout.vTorsoTop).toBeGreaterThanOrEqual(0.92);

    const shellMask = { nx, ny, runsByRow };
    const gown = {
      title: 'Burgundy Embellished Satin Gown',
      caption: 'A stunning burgundy ball gown featuring an embellished sweetheart bodice and flowing satin skirt.',
      sub_category: 'Ball Dresses',
      item_type: 'Ball Gown',
      garment_anatomy: {
        hem_landmark: 'floor',
        sleeve_length: 'cap',
        neckline: 'sweetheart',
        silhouette_shape: 'flared',
      },
    };
    const geo = createRealisticDressGeometry({
      isMale: false,
      garmentText: `${gown.title} ${gown.caption}`,
      garment: gown,
      shellMask,
      topUvLayout,
      aspect: W / H,
    });
    expect(geo.userData.hasStraps).toBe(true);

    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    let maxStrapY = -Infinity;
    let maxStrapOuterX = 0;
    let minOuterCapY = Infinity;
    let minBodiceV = Infinity;
    let maxBodiceV = -Infinity;
    let minBodiceU = Infinity;
    let maxBodiceU = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = Math.abs(pos.getX(i));
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const uVal = uv.getX(i);
      const vVal = uv.getY(i);
      if (x >= 0.11 && x <= 0.21 && y > 1.33) {
        if (y > maxStrapY) maxStrapY = y;
        if (x > maxStrapOuterX) maxStrapOuterX = x;
        if (x >= 0.17 && y < minOuterCapY) minOuterCapY = y;
      }
      if (z > 0.03 && y >= 1.12 && y <= 1.31) {
        if (vVal < minBodiceV) minBodiceV = vVal;
        if (vVal > maxBodiceV) maxBodiceV = vVal;
        if (uVal < minBodiceU) minBodiceU = uVal;
        if (uVal > maxBodiceU) maxBodiceU = uVal;
      }
    }
    // Straps sit flush on shoulder joints (no high air gap, wide deltoid coverage, curved cap drop)
    expect(maxStrapY).toBeGreaterThanOrEqual(1.40);
    expect(maxStrapY).toBeLessThanOrEqual(1.425);
    expect(maxStrapOuterX).toBeGreaterThanOrEqual(0.178);
    expect(minOuterCapY).toBeLessThanOrEqual(1.375);

    // Front bodice maps onto upper embroidered bodice photo pixels centered near bodice X (~0.40)
    expect(maxBodiceV).toBeGreaterThanOrEqual(0.90);
    expect(minBodiceV).toBeGreaterThanOrEqual(0.74);
    expect(minBodiceU).toBeGreaterThanOrEqual(0.24);
    expect(maxBodiceU).toBeLessThanOrEqual(0.56);
  });

  test('detects dual vertical shoulder straps from shellMask even without strap text, adds slender straps, and keeps true strapless dresses strapless', () => {
    const nx = 64;
    const ny = 96;
    const dualStrapRuns = [];
    for (let r = 0; r <= ny; r++) {
      const v = r / ny;
      if (v < 0.04) {
        dualStrapRuns.push([]);
      } else if (v < 0.14) {
        // Two narrow black vertical shoulder straps above bustier cups with wide center gap
        dualStrapRuns.push([[18, 21], [43, 46]]);
      } else {
        // Solid bustier bodice & maxi floral skirt
        dualStrapRuns.push([[15, 49]]);
      }
    }
    const strapDressGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black Floral Midi Dress',
      garment: { title: 'Black Floral Midi Dress', caption: 'Black bodice with red floral print' },
      shellMask: { nx, ny, runsByRow: dualStrapRuns },
      aspect: 0.52,
    });
    expect(strapDressGeo.userData.hasStraps).toBe(true);
    expect(strapDressGeo.userData.neckline).not.toBe('strapless');
    // Front bodice UVs stay below the inter-strap gap (<= 0.87) so background fill never wraps onto chest
    const pos = strapDressGeo.attributes.position;
    const uv = strapDressGeo.attributes.uv;
    const strapRanges = strapDressGeo.userData.thinStrapVertRanges || [];
    const isStrapVert = (idx) => strapRanges.some((r) => idx >= r.start && idx < r.end);
    let maxChestV = 0;
    for (let i = 0; i < pos.count; i++) {
      if (isStrapVert(i)) continue;
      if (pos.getZ(i) > 0.04 && pos.getY(i) >= 1.15 && pos.getY(i) <= 1.32) {
        if (uv.getY(i) > maxChestV) maxChestV = uv.getY(i);
      }
    }
    expect(maxChestV).toBeLessThanOrEqual(0.87);

    // Explicit garment_anatomy.strap_style === 'spaghetti' also enables slender straps
    const explicitStrapGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black Floral Maxi Dress',
      garment: {
        title: 'Black Floral Maxi Dress',
        garment_anatomy: { neckline: 'square', strap_style: 'spaghetti', hem_landmark: 'ankle' },
      },
      aspect: 0.52,
    });
    expect(explicitStrapGeo.userData.hasStraps).toBe(true);
    expect(explicitStrapGeo.userData.neckline).not.toBe('strapless');

    // True strapless tube dress (zero upper vertical straps) MUST remain strapless
    const straplessRuns = [];
    for (let r = 0; r <= ny; r++) {
      straplessRuns.push(r / ny < 0.05 ? [] : [[18, 46]]);
    }
    const straplessGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black Strapless Tube Dress',
      garment: {
        title: 'Black Strapless Tube Dress',
        garment_anatomy: { neckline: 'strapless', strap_style: 'strapless' },
      },
      shellMask: { nx, ny, runsByRow: straplessRuns },
      aspect: 0.52,
    });
    expect(straplessGeo.userData.hasStraps).toBe(false);
    expect(straplessGeo.userData.neckline).toBe('strapless');

    // Fresh-upload regression: "sweetheart bustier bodice" with SegFormer-clipped left strap
    const clippedStrapRuns = [];
    for (let r = 0; r <= ny; r++) {
      const v = r / ny;
      if (v < 0.04) {
        clippedStrapRuns.push([]);
      } else if (v < 0.12) {
        // Left strap clipped short by SegFormer; only right thin strap survives
        clippedStrapRuns.push([[43, 46]]);
      } else if (v < 0.145) {
        // Only 2 rows show both straps right above the bustier cups
        clippedStrapRuns.push([[18, 21], [43, 46]]);
      } else {
        clippedStrapRuns.push([[15, 49]]);
      }
    }
    const bustierGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black Floral Midi Dress',
      garment: {
        title: 'Black Floral Midi Dress',
        caption: 'A black midi dress featuring a sweetheart bustier bodice and vibrant floral print.',
      },
      shellMask: { nx, ny, runsByRow: clippedStrapRuns },
      aspect: 0.52,
    });
    expect(bustierGeo.userData.hasStraps).toBe(true);
    expect(bustierGeo.userData.neckline).not.toBe('strapless');
    const bPos = bustierGeo.attributes.position;
    const bUv = bustierGeo.attributes.uv;
    const bStrapRanges = bustierGeo.userData.thinStrapVertRanges || [];
    const isBStrapVert = (idx) => bStrapRanges.some((r) => idx >= r.start && idx < r.end);
    let maxBustierChestV = 0;
    for (let i = 0; i < bPos.count; i++) {
      if (isBStrapVert(i)) continue;
      if (bPos.getZ(i) > 0.04 && bPos.getY(i) >= 1.15 && bPos.getY(i) <= 1.32) {
        if (bUv.getY(i) > maxBustierChestV) maxBustierChestV = bUv.getY(i);
      }
    }
    expect(maxBustierChestV).toBeLessThanOrEqual(0.86);

    // Thin bustier straps sit centered on the bustier cup apex (~0.084), stay straight
    // with full 20mm ribbon width, hug the front/back skin surface (no floating band),
    // anchor cleanly at the natural bra/underarm line (~1.320 peaks, ~1.296 back),
    // share identical UV color from the intact strap side, and stay straight after morphing.
    expect(Array.isArray(bustierGeo.userData.thinStrapVertRanges)).toBe(true);
    expect(bustierGeo.userData.thinStrapVertRanges.length).toBe(2);
    expect(bustierGeo.userData.isSoftBustierDress).toBe(true);
    expect(bustierGeo.userData.maskBodiceStartV).toBeGreaterThan(0.70);
    expect(bustierGeo.userData.maskBodiceStartV).toBeLessThanOrEqual(0.86);

    const maleCheckGeo = createRealisticDressGeometry({
      isMale: true,
      garmentText: 'Black Floral Maxi Dress with sweetheart neckline',
      garment: { title: 'Black Floral Maxi Dress', category: 'Dress', garment_anatomy: { neckline: 'sweetheart' } },
      shellMask: { nx, ny, runsByRow: clippedStrapRuns },
      aspect: 0.45,
    });
    expect(maleCheckGeo.userData.isSoftBustierDress).toBeUndefined();

    const formalGownGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Burgundy Embellished Satin Gown',
      garment: { title: 'Burgundy Embellished Satin Gown', category: 'Dress', garment_anatomy: { neckline: 'sweetheart', sleeve_length: 'cap' } },
      shellMask: makeWideBallGownMask(64, 96),
      aspect: 0.72,
    });
    expect(formalGownGeo.userData.isSoftBustierDress).toBeUndefined();

    // When curved bra cups sit lower beneath the straps than vBodiceTop, thin straps
    // anchor down directly into the opaque bra-cup edge (zero floating gap).
    const curvedCupRuns = [];
    for (let r = 0; r <= ny; r++) {
      const v = r / ny;
      if (v < 0.04) curvedCupRuns.push([]);
      else if (v < 0.12) curvedCupRuns.push([[43, 46]]);
      else if (v < 0.145) curvedCupRuns.push([[18, 21], [43, 46]]);
      else if (v < 0.26) curvedCupRuns.push([[4, 30], [48, 60]]); // asymmetric cup trigger (left=26 >= 0.45*56); hollow above right strap at x=+0.084
      else curvedCupRuns.push([[4, 60]]);
    }
    const curvedBustierGeo = createRealisticDressGeometry({
      isMale: false,
      garmentText: 'Black Floral Maxi Dress',
      garment: {
        title: 'Black Floral Maxi Dress',
        caption: 'A black maxi dress with sweetheart bustier bodice and thin straps.',
      },
      shellMask: { nx, ny, runsByRow: curvedCupRuns },
      aspect: 0.52,
    });
    const cbPos = curvedBustierGeo.attributes.position;
    let minCurvedStrapFrontY = Infinity;
    for (const rng of curvedBustierGeo.userData.thinStrapVertRanges || []) {
      for (let vi = rng.start; vi < rng.end; vi++) {
        if (cbPos.getZ(vi) > 0.04) {
          minCurvedStrapFrontY = Math.min(minCurvedStrapFrontY, cbPos.getY(vi));
        }
      }
    }
    expect(minCurvedStrapFrontY).toBeLessThan(1.29);

    // Split-cup bodice keeps defined left/right cups AND pins x = 0 cleanly inside the
    // transparent center sweetheart dip (0.5 * (30/64 + 48/64) = 0.609) — zero center spire!
    // Front bodice Z also hugs the chest snugly without the 2.5cm hollow bustBulge gap.
    const cbUv = curvedBustierGeo.attributes.uv;
    let uLeftMid = null;
    let uCenterMid = null;
    let uRightMid = null;
    let maxBodiceFrontZ = -Infinity;
    let maxTopRimFrontZ = -Infinity;
    for (let i = 0; i < cbPos.count; i++) {
      if (cbPos.getZ(i) <= 0.04) continue;
      const y = cbPos.getY(i);
      const z = cbPos.getZ(i);
      const x = cbPos.getX(i);
      if (y >= 1.24 && y <= 1.32 && Math.abs(x) < 0.05 && z > maxBodiceFrontZ) {
        maxBodiceFrontZ = z;
      }
      if (y >= 1.305 && y <= 1.325 && Math.abs(x) < 0.08 && z > maxTopRimFrontZ) {
        maxTopRimFrontZ = z;
      }
      if (y < 1.28 || y > 1.32) continue;
      if (Math.abs(x) < 0.004 && uCenterMid === null) uCenterMid = cbUv.getX(i);
      else if (x > -0.045 && x < -0.015 && uLeftMid === null) uLeftMid = cbUv.getX(i);
      else if (x > 0.015 && x < 0.045 && uRightMid === null) uRightMid = cbUv.getX(i);
    }
    expect(uLeftMid).not.toBeNull();
    expect(uCenterMid).not.toBeNull();
    expect(uRightMid).not.toBeNull();
    expect(uLeftMid).toBeLessThan(30 / 64);
    expect(uCenterMid).toBeGreaterThan(30 / 64);
    expect(uCenterMid).toBeLessThan(48 / 64);
    expect(uRightMid).toBeGreaterThan(48 / 64);
    // Snug against default female torso chest (DEFAULT_TORSO_FEMALE y=1.25 -> 0.180, y=1.32 -> 0.124)
    expect(maxBodiceFrontZ).toBeLessThan(0.192);
    expect(maxTopRimFrontZ).toBeLessThan(0.138);

    // 2D thin-strap detector handles SegFormer-clipped left strap and samples intact right strap color
    const W2 = 100;
    const H2 = 200;
    const alpha2 = new Uint8Array(W2 * H2);
    const rgba2 = new Uint8ClampedArray(W2 * H2 * 4);
    for (let y = 0; y < H2; y++) {
      for (let x = 0; x < W2; x++) {
        let on = false;
        let col = [26, 28, 32];
        if (y < 14 && x >= 78 && x < 83) {
          on = true; // tall intact right strap
          col = [26, 28, 32];
        } else if (y >= 14 && y < 24 && ((x >= 18 && x < 23) || (x >= 78 && x < 83))) {
          on = true; // clipped shorter left strap + right strap
          col = x < 50 ? [120, 40, 40] : [26, 28, 32];
        } else if (y >= 24 && y < 190 && x >= 16 && x < 86) {
          on = true; // solid bodice & skirt
          col = [20, 20, 24];
        }
        if (on) {
          alpha2[y * W2 + x] = 255;
          const o = (y * W2 + x) * 4;
          rgba2[o] = col[0];
          rgba2[o + 1] = col[1];
          rgba2[o + 2] = col[2];
          rgba2[o + 3] = 255;
        }
      }
    }
    const mockCrop2 = {
      getContext: () => ({
        getImageData: (_x, _y, w, h) => ({ data: rgba2.subarray(0, w * h * 4) }),
      }),
    };
    const strap2d = detectDualThinStraps2D(alpha2, mockCrop2, W2, H2);
    expect(strap2d).not.toBeNull();
    expect(strap2d.cutRow).toBe(24);
    expect(strap2d.rightStrapRows).toBeGreaterThan(strap2d.leftStrapRows);
    expect(strap2d.strapHex).toBe('#1a1c20');

    const strapXs = [];
    const strapUs = [];
    let maxThinStrapY = -Infinity;
    let maxFrontStrapZ = -Infinity;
    let minBackStrapZ = Infinity;
    let maxCenterFrontY = -Infinity;
    let maxBackTopY = -Infinity;
    for (let i = 0; i < bPos.count; i++) {
      const ax = Math.abs(bPos.getX(i));
      const y = bPos.getY(i);
      const z = bPos.getZ(i);
      if (y > 1.35 && ax >= 0.070 && ax <= 0.100) {
        strapXs.push(ax);
        strapUs.push(bUv.getX(i));
        if (y > maxThinStrapY) maxThinStrapY = y;
      }
      if (y >= 1.310 && y <= 1.322 && (Math.abs(ax - 0.074) < 0.001 || Math.abs(ax - 0.094) < 0.001) && z > 0.04) {
        if (z > maxFrontStrapZ) maxFrontStrapZ = z;
      }
      if (y >= 1.288 && y <= 1.300 && (Math.abs(ax - 0.074) < 0.001 || Math.abs(ax - 0.094) < 0.001) && z < -0.02) {
        if (z < minBackStrapZ) minBackStrapZ = z;
      }
      if (z > 0.05 && ax < 0.02 && y > 1.20) {
        if (y > maxCenterFrontY) maxCenterFrontY = y;
      }
      if (z < -0.02 && ax < 0.04 && y > 1.20 && y < 1.35) {
        if (y > maxBackTopY) maxBackTopY = y;
      }
    }
    expect(strapXs.length).toBeGreaterThan(10);
    // Both left & right straps sample the EXACT same U coordinate (intact strap color — no brown/red mismatch)
    expect(Math.max(...strapUs) - Math.min(...strapUs)).toBeLessThanOrEqual(0.001);
    const minStrapX = Math.min(...strapXs);
    const maxStrapX = Math.max(...strapXs);
    expect(minStrapX).toBeCloseTo(0.074, 3);
    expect(maxStrapX).toBeCloseTo(0.094, 3);
    // Hugs shoulder ridge crest including 7mm clearance
    expect(maxThinStrapY).toBeGreaterThanOrEqual(1.420);
    expect(maxThinStrapY).toBeLessThanOrEqual(1.434);
    // Soft sweetheart bustier front & back sit at natural bra/underarm line (no fake floral band or tall black wall)
    expect(maxCenterFrontY).toBeGreaterThanOrEqual(1.28);
    expect(maxCenterFrontY).toBeLessThanOrEqual(1.315);
    expect(maxBackTopY).toBeLessThanOrEqual(1.305);
    expect(maxFrontStrapZ).toBeLessThanOrEqual(0.128);
    expect(minBackStrapZ).toBeGreaterThanOrEqual(-0.070);

    // After applying dynamic female shoulder/bust morphs, thin straps MUST stay razor-straight in X
    const cellSize = 0.04;
    const toKey = (x, y, z) => {
      const ix = Math.floor(x / cellSize);
      const iy = Math.floor(y / cellSize);
      const iz = Math.floor(z / cellSize);
      return ((ix + 512) & 0x3FF) | (((iy + 512) & 0x3FF) << 10) | (((iz + 512) & 0x3FF) << 20);
    };
    const mockGrid = new Map();
    const basePts = [
      [0.074, 1.40, 0.04],
      [0.094, 1.40, 0.04],
      [-0.074, 1.40, 0.04],
      [-0.094, 1.40, 0.04],
    ];
    basePts.forEach(([x, y, z], idx) => {
      const k = toKey(x, y, z);
      if (!mockGrid.has(k)) mockGrid.set(k, []);
      mockGrid.get(k).push(idx);
    });
    const mockField = {
      isMale: false,
      cellSize,
      grid: mockGrid,
      fullGrid: mockGrid,
      targets: {
        // Deliberately uneven X deltas on inner vs outer edges to prove straightening works!
        shoulders_wide: new Float32Array([
          0.028, 0.0, 0.0,
          -0.012, 0.0, 0.0,
          -0.028, 0.0, 0.0,
          0.012, 0.0, 0.0,
        ]),
        busty: new Float32Array([
          0.0, 0.0, 0.02,
          0.0, 0.0, 0.02,
          0.0, 0.0, 0.02,
          0.0, 0.0, 0.02,
        ]),
      },
      basePositions: new Float32Array(basePts.flat()),
      torsoIndices: [0, 1, 2, 3],
    };
    const morphed = applyAvatarMorphsToGeometry(bustierGeo, mockField, { shoulders_wide: 0.8, busty: 0.6 });
    const mPos = morphed.attributes.position;
    for (const rng of bustierGeo.userData.thinStrapVertRanges) {
      const innerXs = [];
      const outerXs = [];
      for (let vi = rng.start; vi < rng.end; vi += 2) {
        innerXs.push(mPos.getX(vi));
        outerXs.push(mPos.getX(vi + 1));
      }
      expect(Math.max(...innerXs) - Math.min(...innerXs)).toBeLessThanOrEqual(0.001);
      expect(Math.max(...outerXs) - Math.min(...outerXs)).toBeLessThanOrEqual(0.001);
    }

    // Back synthesis for women's clothing NEVER copies contrasting front bra cups onto the back,
    // while male clothing (`isMale: true`) is completely unaffected.
    const makeBustierCanvas = () => {
      const W = 60;
      const H = 100;
      const data = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          if (x < 10 || x >= 50 || y < 5) continue;
          if (y < 30) {
            // Solid black bra cups with subtle grey cup shading on outer left cup (x=12..17, y=16..22)
            const isCupMark = x >= 12 && x <= 17 && y >= 16 && y <= 22;
            data[o] = isCupMark ? 68 : 18;
            data[o + 1] = isCupMark ? 68 : 18;
            data[o + 2] = isCupMark ? 72 : 20;
            data[o + 3] = 255;
          } else {
            // Red/black floral skirt
            const isRed = ((x + y) % 7) < 3;
            data[o] = isRed ? 200 : 20;
            data[o + 1] = isRed ? 30 : 20;
            data[o + 2] = isRed ? 30 : 20;
            data[o + 3] = 255;
          }
        }
      }
      return { width: W, height: H, _src: data };
    };
    const origCreateEl = document.createElement.bind(document);
    let capturedOut = null;
    const createSpy = jest.spyOn(document, 'createElement').mockImplementation((tag) => {
      const el = origCreateEl(tag);
      if (tag === 'canvas') {
        el.getContext = () => ({
          drawImage: (src) => { el._buf = new Uint8ClampedArray(src._src); },
          getImageData: () => ({ data: new Uint8ClampedArray(el._buf), width: el.width, height: el.height }),
          putImageData: (img) => { capturedOut = img.data; },
          fillStyle: '',
          fillRect: () => {},
        });
      }
      return el;
    });
    try {
      const wCanvas = makeBustierCanvas();
      synthesizeBackFabricCanvas(wCanvas, '#121214', {
        rawSlot: 'dress',
        isMale: false,
        preserveSurface: true,
        garmentText: 'Black Floral Maxi Dress with sweetheart bustier bodice',
        fabricTile: { isPatterned: true },
      });
      expect(capturedOut).toBeTruthy();
      // Outer front bra cup shading at (x=14, y=19) MUST be flattened to solid dark back fabric (~18)
      expect(capturedOut[(19 * 60 + 14) * 4]).toBeLessThan(30);
      // Skirt red floral pixel at (x=25, y=60) MUST stay preserved below the underbust seam
      expect(capturedOut[(60 * 60 + 25) * 4]).toBeGreaterThan(150);

      capturedOut = null;
      const mCanvas = makeBustierCanvas();
      synthesizeBackFabricCanvas(mCanvas, '#121214', {
        rawSlot: 'top',
        isMale: true,
        preserveSurface: true,
        garmentText: 'Mens Graphic Shirt',
        fabricTile: { isPatterned: true },
      });
      const maleOut = capturedOut;

      capturedOut = null;
      const bCanvas = makeBustierCanvas();
      synthesizeBackFabricCanvas(bCanvas, '#121214', {
        rawSlot: 'top',
        preserveSurface: true,
        garmentText: 'Mens Graphic Shirt',
        fabricTile: { isPatterned: true },
      });
      // Male clothing output is 100% byte-for-byte identical to pre-existing behavior (zero side effects)
      expect(maleOut).toEqual(capturedOut);
    } finally {
      createSpy.mockRestore();
    }
  });
});
