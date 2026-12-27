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
import { resolveShellFit } from '../anatomicalGarmentGeometry';
import { generateDescriptiveOutfitTitle } from '../outfitLocalization';
import {
  canonicalSubCategoryKey,
  canonicalCategoryForSubCategory,
  labelForSubCategory,
} from '@dressapp/api-client';
import { FittedGarmentLayer } from '../../components/AvatarViewer2D';
import { getDefaultAvatarAnatomy } from '../../components/DynamicAvatar';
import { getGarmentAnatomicalEnvelope } from '../closetGarmentFitter';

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
});
