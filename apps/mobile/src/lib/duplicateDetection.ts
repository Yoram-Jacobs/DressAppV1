/**
 * apps/mobile/src/lib/duplicateDetection.ts
 *
 * Thin typed Mobile shim over @dressapp/api-client duplicateDetection (ADR-0023).
 * Keeps platform SHA-256 hashing via expo-crypto.
 */
import * as Crypto from 'expo-crypto';
import * as shared from '@dressapp/api-client';

export const HAMMING_THRESHOLD = shared.HAMMING_THRESHOLD;
export const HAMMING_THRESHOLD_STRICT = shared.HAMMING_THRESHOLD_STRICT;
export const COLOR_THRESHOLD = shared.COLOR_THRESHOLD;
export const HAMMING_SENTINEL = shared.HAMMING_SENTINEL;
export const COLOR_SENTINEL = shared.COLOR_SENTINEL;

export interface PhotoFingerprint {
  uri: string;
  base64?: string;
  sha256?: string | null;
  phash?: string | null;
  color_sig?: string | null;
  filename?: string | null;
  size_bytes?: number | null;
}

export interface DuplicateMatchResult {
  sha256?: string | null;
  phash?: string | null;
  filename?: string | null;
  size_bytes?: number | null;
  matchKey: string;
  previewUrl?: string;
  existing?: {
    id: string;
    title?: string;
    item_type?: string;
    sub_category?: string;
    color?: string;
    thumbnail_data_url?: string;
    is_duplicate?: boolean;
  };
}

/**
 * Compute SHA-256 hex digest for a string (typically clean base64 data).
 */
export async function computeSha256(data: string): Promise<string> {
  if (!data) return '';
  try {
    return await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, data);
  } catch (e) {
    console.warn('computeSha256 failed:', e);
    return '';
  }
}

export const hammingDistance = (a?: string | null, b?: string | null): number =>
  shared.hammingDistance(a, b);

export const colorDistance = (a?: string | null, b?: string | null): number =>
  shared.colorDistance(a, b);

export const isDuplicateMatch = (params?: {
  shaA?: string | null;
  shaB?: string | null;
  phashA?: string | null;
  phashB?: string | null;
  colorA?: string | null;
  colorB?: string | null;
  hammingThreshold?: number;
  hammingThresholdStrict?: number;
  colorThreshold?: number;
}): boolean => shared.isDuplicateMatch(params);

export const findDuplicatesInCloset = (
  fingerprints: PhotoFingerprint[],
  closetItems: any[]
): { matches: DuplicateMatchResult[] } =>
  shared.findDuplicatesInCloset(fingerprints, closetItems) as { matches: DuplicateMatchResult[] };
