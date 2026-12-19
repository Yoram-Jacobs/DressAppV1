/**
 * Thin Web re-export shim for @dressapp/api-client duplicateDetection (ADR-0023).
 */
import {
  HAMMING_THRESHOLD,
  HAMMING_THRESHOLD_STRICT,
  COLOR_THRESHOLD,
  HAMMING_SENTINEL,
  COLOR_SENTINEL,
  hammingDistance,
  colorDistance,
  isDuplicateMatch,
  findDuplicatesInCloset,
} from '@dressapp/api-client';

export {
  HAMMING_THRESHOLD,
  HAMMING_THRESHOLD_STRICT,
  COLOR_THRESHOLD,
  HAMMING_SENTINEL,
  COLOR_SENTINEL,
  hammingDistance,
  colorDistance,
  isDuplicateMatch,
  findDuplicatesInCloset,
};

export const __testables = {
  HAMMING_THRESHOLD,
  HAMMING_THRESHOLD_STRICT,
  COLOR_THRESHOLD,
  HAMMING_SENTINEL,
  COLOR_SENTINEL,
};
