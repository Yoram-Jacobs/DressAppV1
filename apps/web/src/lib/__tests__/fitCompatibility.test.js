import {
  presentListingFit,
  checkListingFit,
  getCardFitBadge,
} from '../fitCompatibility';

describe('fitCompatibility thin presenter', () => {
  const mockT = (key, params) => {
    if (key === 'market.fitCheck.reasoningMenOnWomen') {
      return "Tailored for Men's proportions.";
    }
    if (key === 'market.fitCheck.reasoningWomenOnMen') {
      return "Tailored for Women's proportions.";
    }
    if (key === 'market.fitCheck.reasoningTooLarge') {
      return `Listing is ${params?.listingSize}, larger than ${params?.userSize}.`;
    }
    if (key === 'market.fitCheck.reasoningTooSmall') {
      return `Listing is ${params?.listingSize}, smaller than ${params?.userSize}.`;
    }
    return params?.defaultValue || key;
  };

  it('returns neutral verdict when server fit_match is absent', () => {
    const res = checkListingFit({ category: 'Top', size: 'XXL', gender: 'men' }, { sex: 'female' }, mockT);
    expect(res.isCompatible).toBe(true);
    expect(res.hasMismatch).toBe(false);
    expect(res.fitMethod).toBeNull();
    expect(res.reasoningPoints).toEqual([]);
    expect(getCardFitBadge({ category: 'Top' }, mockT)).toBeNull();
  });

  it('formats label_fallback gender mismatch from server verdict', () => {
    const listing = {
      category: 'Top',
      size: 'M',
      fit_match: {
        method: 'label_fallback',
        status: 'mismatch',
        gender_match: false,
        gender_reason: 'men_on_women',
        listing_gender: 'men',
        buyer_gender: 'women',
        size_match: true,
        size_difference: 'exact',
        buyer_size: 'M',
        fits_me_eligible: false,
      },
    };
    const result = presentListingFit(listing, null, mockT);
    expect(result.hasGenderMismatch).toBe(true);
    expect(result.hasSizeMismatch).toBe(false);
    expect(result.hasMismatch).toBe(true);
    expect(result.isCompatible).toBe(false);
    expect(result.reasoning).toContain("Tailored for Men's proportions.");
  });

  it('formats label_fallback size too_large and too_small from server verdict', () => {
    const large = checkListingFit(
      {
        category: 'Top',
        size: 'XL',
        fit_match: {
          method: 'label_fallback',
          status: 'mismatch',
          gender_match: true,
          listing_gender: 'unisex',
          buyer_gender: 'men',
          size_match: false,
          size_difference: 'too_large',
          buyer_size: 'M',
          fits_me_eligible: false,
        },
      },
      null,
      mockT
    );
    expect(large.hasGenderMismatch).toBe(false);
    expect(large.hasSizeMismatch).toBe(true);
    expect(large.reasoning).toContain('Listing is XL, larger than M.');

    const small = checkListingFit(
      {
        category: 'Bottom',
        size: '28',
        fit_match: {
          method: 'label_fallback',
          status: 'mismatch',
          gender_match: true,
          listing_gender: 'men',
          buyer_gender: 'men',
          size_match: false,
          size_difference: 'too_small',
          buyer_size: '32',
          fits_me_eligible: false,
        },
      },
      null,
      mockT
    );
    expect(small.reasoning).toContain('Listing is 28, smaller than 32.');
  });

  it('formats combined gender and size mismatch together', () => {
    const result = checkListingFit(
      {
        category: 'Bottom',
        size: '36',
        fit_match: {
          method: 'label_fallback',
          status: 'mismatch',
          gender_match: false,
          gender_reason: 'men_on_women',
          listing_gender: 'men',
          buyer_gender: 'women',
          size_match: false,
          size_difference: 'too_large',
          buyer_size: '30',
          fits_me_eligible: false,
        },
      },
      null,
      mockT
    );
    expect(result.hasGenderMismatch).toBe(true);
    expect(result.hasSizeMismatch).toBe(true);
    expect(result.reasoningPoints.length).toBe(2);
    expect(result.badgeVariant).toBe('destructive');
  });

  it('formats body_measurements match, close, and mismatch verdicts + card badges', () => {
    const baseListing = {
      category: 'Top',
      size: 'M',
      fit_match: {
        method: 'body_measurements',
        status: 'match',
        score: 96,
        direction: 'similar',
        gender_match: true,
        listing_gender: 'men',
        buyer_gender: 'men',
        buyer_size: 'S',
        dimensions: [
          { key: 'chest', role: 'primary', status: 'match', direction: 'similar', delta_band: 'within_tolerance' },
        ],
      },
    };
    const matchRes = presentListingFit(baseListing, null, mockT);
    expect(matchRes.isMeasurementMatch).toBe(true);
    expect(matchRes.isCompatible).toBe(true);
    expect(matchRes.fitScore).toBe(96);
    expect(matchRes.dimensions[0].label).toBe('Chest');
    expect(matchRes.dimensions[0].deltaLabel).toBe('Similar fit');
    expect(getCardFitBadge(baseListing, mockT)).toEqual({
      tone: 'match',
      method: 'body_measurements',
      label: 'Fits You',
    });

    const closeListing = {
      ...baseListing,
      fit_match: { ...baseListing.fit_match, status: 'close', direction: 'likely_too_small', score: 78 },
    };
    expect(presentListingFit(closeListing, null, mockT).isCloseFit).toBe(true);
    expect(getCardFitBadge(closeListing, mockT)?.tone).toBe('close');

    const mismatchListing = {
      ...baseListing,
      fit_match: { ...baseListing.fit_match, status: 'mismatch', direction: 'likely_too_large', score: 30 },
    };
    expect(presentListingFit(mismatchListing, null, mockT).hasSizeMismatch).toBe(true);
    expect(getCardFitBadge(mismatchListing, mockT)?.tone).toBe('mismatch');
  });

  it('formats accessory_exempt and hides card badge for accessories', () => {
    const acc = {
      category: 'Accessory',
      fit_match: {
        method: 'accessory_exempt',
        status: 'match',
        score: 100,
        gender_match: true,
        listing_gender: 'unisex',
        buyer_gender: 'women',
      },
    };
    const res = presentListingFit(acc, null, mockT);
    expect(res.fitMethod).toBe('accessory_exempt');
    expect(res.isCompatible).toBe(true);
    expect(getCardFitBadge(acc, mockT)).toBeNull();
  });
});
