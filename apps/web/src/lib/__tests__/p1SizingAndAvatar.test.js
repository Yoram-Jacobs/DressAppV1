import '@testing-library/jest-dom';
import { checkListingFit } from '../fitCompatibility';
import { deriveSizeFromPreferences } from '../size_preferences';

jest.mock('@react-three/fiber', () => ({
  Canvas: () => null,
  useFrame: jest.fn(),
  useThree: () => ({}),
}));

jest.mock('@react-three/drei', () => ({
  useGLTF: Object.assign(() => ({ scene: { clone: () => ({ traverse: () => {} }) } }), { preload: jest.fn() }),
}));

jest.mock('three', () => ({
  Color: function Color() {},
}));

import { getFullAvatarAnatomy } from '../../components/DynamicAvatar';

describe('P1 Sizing, Fit Compatibility & 2D ANSUR II Calibration', () => {
  test('BUG-ML-05: deriveSizeFromPreferences handles Hebrew categories and checkListingFit formats server fit_match', () => {
    const user = {
      sex: 'male',
      body_measurements: { shirt_size: 'M', shoe_size_us: '9' },
    };
    expect(deriveSizeFromPreferences(user, { category: 'חלק עליון' })).toBe('M');
    expect(deriveSizeFromPreferences(user, { category: 'Footwear' })).toBe('9');
    const fit = checkListingFit(
      {
        category: 'חלק עליון',
        size: 'M/L',
        gender: 'men',
        fit_match: {
          method: 'label_fallback',
          status: 'fallback',
          gender_match: true,
          listing_gender: 'men',
          buyer_gender: 'men',
          size_match: true,
          size_difference: 'exact',
          buyer_size: 'M',
          fits_me_eligible: true,
        },
      },
      user
    );
    expect(fit.isCompatible).toBe(true);
    expect(fit.hasSizeMismatch).toBe(false);
  });

  test('BUG-2D-01: getFullAvatarAnatomy uses ANSUR II calibrated chest & hip breadths', () => {
    const maleAnat = getFullAvatarAnatomy({
      height: 178,
      shoulders: 42,
      chest: 100,
      waist: 88,
      hip: 96,
      gender: 'male',
    });
    expect(maleAnat.wChest).toBeGreaterThan(26.5);
    expect(maleAnat.wChest).toBeLessThan(29.8);
    expect(maleAnat.wHip).toBeGreaterThan(31.5);
    expect(maleAnat.wHip).toBeLessThan(34.5);

    const femaleAnat = getFullAvatarAnatomy({
      height: 165,
      shoulders: 37,
      chest: 89,
      waist: 74,
      hip: 96.5,
      gender: 'female',
    });
    expect(femaleAnat.wChest).toBeGreaterThan(25.0);
    expect(femaleAnat.wChest).toBeLessThan(27.5);
    expect(femaleAnat.wHip).toBeGreaterThan(32.5);
    expect(femaleAnat.wHip).toBeLessThan(35.0);
  });
});
