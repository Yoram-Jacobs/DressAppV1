/**
 * packages/api-client/src/fitPresenter.js
 *
 * Thin, platform-agnostic presenter for server-computed `listing.fit_match` verdicts.
 * Zero client-side size parsing, unit conversion, or gender regexes live here —
 * the FastAPI backend (`backend/app/services/fit_matching.py`) is the single
 * authority for fit evaluation and privacy masking.
 */

const DIMENSION_LABELS = {
  height: ['market.fitCheck.dimHeight', 'Height'],
  weight: ['market.fitCheck.dimWeight', 'Weight'],
  chest: ['market.fitCheck.dimChest', 'Chest'],
  waist: ['market.fitCheck.dimWaist', 'Waist'],
  hip: ['market.fitCheck.dimHip', 'Hip'],
  foot_length: ['market.fitCheck.dimFootLength', 'Foot Length'],
};

const DELTA_BAND_LABELS = {
  within_tolerance: ['market.fitCheck.deltaMatch', 'Similar fit'],
  slightly_smaller: ['market.fitCheck.deltaSlightlySmaller', 'Slightly smaller'],
  slightly_larger: ['market.fitCheck.deltaSlightlyLarger', 'Slightly larger'],
  much_smaller: ['market.fitCheck.deltaMuchSmaller', 'Much smaller'],
  much_larger: ['market.fitCheck.deltaMuchLarger', 'Much larger'],
};

const defaultT = (key, opts) => opts?.defaultValue || key;

function emptyFitResult() {
  return {
    isCompatible: true,
    hasMismatch: false,
    hasGenderMismatch: false,
    hasSizeMismatch: false,
    hasMissingData: false,
    isMeasurementMatch: false,
    isCloseFit: false,
    fitMethod: null,
    fitStatus: null,
    fitScore: null,
    dimensions: [],
    missingBuyerFields: [],
    reasoning: '',
    reasoningPoints: [],
  };
}

function formatGenderLabel(gender, t) {
  if (!gender) {
    return t('market.fitCheck.genderNotSpecified', { defaultValue: 'Not specified' });
  }
  const cap = gender.charAt(0).toUpperCase() + gender.slice(1);
  return t(`market.fitCheck.gender${cap}`, { defaultValue: gender });
}

function buildGenderPoint(fm, t) {
  const gKey =
    fm.gender_reason === 'men_on_women'
      ? 'reasoningMenOnWomen'
      : fm.gender_reason === 'women_on_men'
      ? 'reasoningWomenOnMen'
      : 'reasoningKids';
  const defaultValue =
    gKey === 'reasoningMenOnWomen'
      ? "This garment is tailored for Men's proportions, while your profile is Female. Proportions may differ."
      : gKey === 'reasoningWomenOnMen'
      ? "This garment is tailored for Women's proportions, while your profile is Male. Proportions may differ."
      : 'This item is sized for children/kids and will not fit adult dimensions.';
  return {
    type: 'gender',
    title: t('market.fitCheck.genderMismatch', { defaultValue: 'Gender Mismatch' }),
    text: t(`market.fitCheck.${gKey}`, { defaultValue }),
  };
}

export function getCardFitBadge(listing, t = defaultT) {
  const fm = listing?.fit_match;
  if (!fm || fm.method === 'accessory_exempt') return null;
  if (fm.status === 'match') {
    return {
      tone: 'match',
      method: fm.method,
      label: t('market.fitCheck.badgeFitsYou', { defaultValue: 'Fits You' }),
    };
  }
  if (fm.status === 'close') {
    return {
      tone: 'close',
      method: fm.method,
      label: t('market.fitCheck.badgeCloseFit', { defaultValue: 'Close Fit' }),
    };
  }
  if (fm.status === 'mismatch') {
    return {
      tone: 'mismatch',
      method: fm.method,
      label: t('market.fitCheck.badgeMismatch', { defaultValue: 'Size Mismatch' }),
    };
  }
  return null;
}

/**
 * Format a listing's server-computed `fit_match` verdict into localized UI copy.
 * When `listing.fit_match` is absent (logged-out viewer, seller viewing own listing,
 * or unhydrated offline cache), returns a neutral verdict without client-side math.
 */
export function presentListingFit(listing, user, t = defaultT) {
  const fm = listing?.fit_match;
  if (!listing || !fm) {
    return emptyFitResult();
  }

  const listingGender = fm.listing_gender || null;
  const userGender = fm.buyer_gender || null;
  const listingGenderText = formatGenderLabel(listingGender, t);
  const userGenderText = formatGenderLabel(userGender, t);
  const rawCat = listing.category || 'Garment';
  const categoryLabel = t(`taxonomy.categories.${String(rawCat).toLowerCase()}`, {
    defaultValue: rawCat,
  });
  const listingSize = listing.size || '';
  const userSize = fm.buyer_size || '';
  const notSpecified = t('market.fitCheck.genderNotSpecified', { defaultValue: 'Not specified' });
  const missingBuyerFields = Array.isArray(fm.missing_buyer_fields)
    ? fm.missing_buyer_fields
    : [];

  // 1. Accessory exempt
  if (fm.method === 'accessory_exempt') {
    const hasGenderMismatch = fm.gender_match === false;
    const reasoningPoints = hasGenderMismatch ? [buildGenderPoint(fm, t)] : [];
    return {
      isCompatible: !hasGenderMismatch,
      hasMismatch: hasGenderMismatch,
      hasGenderMismatch,
      hasSizeMismatch: false,
      hasMissingData: false,
      isMeasurementMatch: false,
      isCloseFit: false,
      fitMethod: 'accessory_exempt',
      fitStatus: fm.status || 'match',
      fitScore: typeof fm.score === 'number' ? fm.score : (hasGenderMismatch ? 0 : 100),
      dimensions: [],
      missingBuyerFields: [],
      listingGender,
      userGender,
      listingGenderText,
      userGenderText,
      listingSize: listingSize || notSpecified,
      userSize: userSize || notSpecified,
      category: categoryLabel,
      reasoning: reasoningPoints[0]?.text || '',
      reasoningPoints,
      title: hasGenderMismatch
        ? t('market.fitCheck.genderMismatch', { defaultValue: 'Gender Mismatch' })
        : t('market.fitCheck.accessoryExempt', { defaultValue: 'One-size / accessory item' }),
    };
  }

  // 2. Body-measurement match
  if (fm.method === 'body_measurements') {
    const dimensions = Array.isArray(fm.dimensions)
      ? fm.dimensions.map((d) => {
          const [labelKey, labelDef] = DIMENSION_LABELS[d.key] || [d.key, d.key];
          const [bandKey, bandDef] = DELTA_BAND_LABELS[d.delta_band] || [d.delta_band, d.delta_band];
          return {
            ...d,
            label: t(labelKey, { defaultValue: labelDef }),
            deltaLabel: t(bandKey, { defaultValue: bandDef }),
          };
        })
      : [];

    const status = fm.status || 'match';
    const hasGenderMismatch = fm.gender_match === false;
    const hasMismatch = status === 'mismatch';
    const isCloseFit = status === 'close';
    const hasSizeMismatch = hasMismatch && !hasGenderMismatch;
    const reasoningPoints = [];

    if (hasGenderMismatch) {
      reasoningPoints.push(buildGenderPoint(fm, t));
    }

    let title = t('market.fitCheck.measurementMatchTitle', { defaultValue: 'Great Fit Match' });
    let summary = t('market.fitCheck.measurementMatchSummary', {
      defaultValue:
        'Based on seller and buyer body measurements (more accurate than regional CN/EU/US size tags).',
    });

    if (hasGenderMismatch) {
      title = t('market.fitCheck.genderMismatch', { defaultValue: 'Gender Mismatch' });
      summary = reasoningPoints[0]?.text || summary;
    } else if (hasMismatch) {
      title = t('market.fitCheck.measurementMismatchTitle', { defaultValue: 'Size Mismatch' });
      summary =
        fm.direction === 'likely_too_small'
          ? t('market.fitCheck.measurementTooSmall', {
              defaultValue:
                "The seller's measurements are noticeably smaller than yours — this item will likely fit too tight.",
            })
          : fm.direction === 'likely_too_large'
          ? t('market.fitCheck.measurementTooLarge', {
              defaultValue:
                "The seller's measurements are noticeably larger than yours — this item will likely fit loose or oversized.",
            })
          : t('market.fitCheck.measurementMixed', {
              defaultValue:
                "Your body measurements differ from the seller's across key dimensions.",
            });
    } else if (isCloseFit) {
      title = t('market.fitCheck.measurementCloseTitle', { defaultValue: 'Close Fit' });
      summary =
        fm.direction === 'likely_too_small'
          ? t('market.fitCheck.measurementCloseSnug', {
              defaultValue: 'Close to your body measurements — may fit slightly snug.',
            })
          : fm.direction === 'likely_too_large'
          ? t('market.fitCheck.measurementCloseRelaxed', {
              defaultValue: 'Close to your body measurements — may fit slightly relaxed.',
            })
          : t('market.fitCheck.measurementCloseGeneral', {
              defaultValue: 'Close to your body measurements — check the breakdown below.',
            });
    }

    reasoningPoints.push({
      type: status === 'match' ? 'info' : 'size',
      title,
      text: summary,
    });

    return {
      isCompatible: !hasMismatch,
      hasMismatch,
      hasGenderMismatch,
      hasSizeMismatch,
      hasMissingData: false,
      isMeasurementMatch: true,
      isCloseFit,
      fitMethod: fm.method,
      fitStatus: status,
      fitScore: typeof fm.score === 'number' ? fm.score : null,
      fitDirection: fm.direction || null,
      dimensions,
      fallbackReason: null,
      missingBuyerFields,
      listingGender,
      userGender,
      listingGenderText,
      userGenderText,
      listingSize: listingSize || notSpecified,
      userSize: userSize || notSpecified,
      category: categoryLabel,
      reasoning: summary,
      reasoningPoints,
      title,
      badgeVariant: hasMismatch ? 'destructive' : 'outline',
      badgeLabel: title,
    };
  }

  // 3. Label fallback verdict (authoritative server fields)
  const hasGenderMismatch = fm.gender_match === false;
  const hasSizeMismatch = fm.size_match === false;
  const missingUserSize = fm.size_difference === 'missing_user';
  const hasMismatch = hasGenderMismatch || hasSizeMismatch;
  const hasMissingData = !userGender || missingUserSize;
  const reasoningPoints = [];

  if (hasGenderMismatch) {
    reasoningPoints.push(buildGenderPoint(fm, t));
  }

  if (hasSizeMismatch) {
    const sizeDiff = fm.size_difference;
    const sizeReasonKey =
      sizeDiff === 'too_large'
        ? 'reasoningTooLarge'
        : sizeDiff === 'too_small'
        ? 'reasoningTooSmall'
        : 'reasoningDifferent';
    const text = t(`market.fitCheck.${sizeReasonKey}`, {
      listingSize: listingSize || 'N/A',
      userSize: userSize || 'N/A',
      category: categoryLabel,
      defaultValue:
        sizeDiff === 'too_large'
          ? `The listing is size ${listingSize}, which is larger than your profile size (${userSize}) for ${categoryLabel}. It will likely fit loose or oversized.`
          : sizeDiff === 'too_small'
          ? `The listing is size ${listingSize}, which is smaller than your profile size (${userSize}) for ${categoryLabel}. It will likely fit too tight.`
          : `The listing is size ${listingSize}, while your profile size is ${userSize} for ${categoryLabel}.`,
    });
    reasoningPoints.push({
      type: 'size',
      title: t('market.fitCheck.sizeMismatch', { defaultValue: 'Size Mismatch' }),
      text,
    });
  }

  if (missingUserSize && listingSize) {
    reasoningPoints.push({
      type: 'info',
      title: t('market.fitCheck.incompleteProfileTip', { defaultValue: 'Size preference missing' }),
      text: t('market.fitCheck.reasoningMissingUserSize', {
        category: categoryLabel,
        defaultValue: `Your profile does not have a saved size for ${categoryLabel}. Check your body measurements in Profile.`,
      }),
    });
  }

  let title = t('market.fitCheck.fitMatchVerified', {
    defaultValue: 'Size & gender match your wardrobe profile',
  });
  if (hasGenderMismatch && hasSizeMismatch) {
    title = t('market.fitCheck.bothMismatch', { defaultValue: 'Gender & Size Mismatch' });
  } else if (hasGenderMismatch) {
    title = t('market.fitCheck.genderMismatch', { defaultValue: 'Gender Mismatch' });
  } else if (hasSizeMismatch) {
    title = t('market.fitCheck.sizeMismatch', { defaultValue: 'Size Mismatch' });
  } else if (hasMissingData) {
    title = t('market.fitCheck.title', { defaultValue: 'Fit & Compatibility Notice' });
  }

  let badgeVariant = 'outline';
  let badgeLabel = t('market.fitCheck.fitMatchVerified', { defaultValue: 'Verified Fit' });
  if (hasMismatch) {
    badgeVariant = 'destructive';
    badgeLabel = title;
  } else if (hasMissingData) {
    badgeVariant = 'secondary';
    badgeLabel = t('market.fitCheck.incompleteProfileTip', { defaultValue: 'Fit Unverified' });
  }

  return {
    isCompatible: !hasMismatch,
    hasMismatch,
    hasGenderMismatch,
    hasSizeMismatch,
    hasMissingData,
    isMeasurementMatch: false,
    isCloseFit: false,
    fitMethod: 'label_fallback',
    fitStatus: fm.status || (hasMismatch ? 'mismatch' : 'fallback'),
    fitScore: null,
    dimensions: [],
    fallbackReason: fm.fallback_reason || null,
    missingBuyerFields,
    listingGender,
    userGender,
    listingGenderText,
    userGenderText,
    listingSize: listingSize || notSpecified,
    userSize: userSize || notSpecified,
    category: categoryLabel,
    reasoning: reasoningPoints.map((p) => p.text).join(' '),
    reasoningPoints,
    title,
    badgeVariant,
    badgeLabel,
  };
}

export const checkListingFit = presentListingFit;
