/**
 * Canonical client-side duplicate detection for DressApp Web and Mobile (ADR-0023).
 *
 * 1:1 port of `backend/app/services/image_hash.py` (`is_duplicate_match`), keeping
 * thresholds, colour gate, and strict no-colour fallback identical across both apps
 * and the backend. Zero DOM, React, or React Native dependencies.
 */

export const HAMMING_THRESHOLD = 10;
export const HAMMING_THRESHOLD_STRICT = 3;
export const COLOR_THRESHOLD = 220;

export const HAMMING_SENTINEL = 65;
export const COLOR_SENTINEL = 10_000;

/**
 * Hamming distance between two equal-length hex aHash digests.
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 * @returns {number}
 */
export function hammingDistance(a, b) {
  if (!a || !b || a.length !== b.length) return HAMMING_SENTINEL;
  try {
    let dist = 0;
    for (let i = 0; i < a.length; i += 2) {
      const ai = parseInt(a.slice(i, i + 2), 16);
      const bi = parseInt(b.slice(i, i + 2), 16);
      if (Number.isNaN(ai) || Number.isNaN(bi)) return HAMMING_SENTINEL;
      let x = ai ^ bi;
      while (x) {
        dist += 1;
        x &= x - 1;
      }
    }
    return dist;
  } catch {
    return HAMMING_SENTINEL;
  }
}

/**
 * Manhattan distance between two equal-length hex colour signatures.
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 * @returns {number}
 */
export function colorDistance(a, b) {
  if (!a || !b || a.length !== b.length) return COLOR_SENTINEL;
  try {
    let dist = 0;
    for (let i = 0; i < a.length; i += 2) {
      const ai = parseInt(a.slice(i, i + 2), 16);
      const bi = parseInt(b.slice(i, i + 2), 16);
      if (Number.isNaN(ai) || Number.isNaN(bi)) return COLOR_SENTINEL;
      dist += Math.abs(ai - bi);
    }
    return dist;
  } catch {
    return COLOR_SENTINEL;
  }
}

/**
 * Single source of truth for "are these two images duplicates?".
 *   1. Exact SHA-256 match → duplicate.
 *   2. Both have colour signatures → Hamming <= hammingThreshold AND colorDistance <= colorThreshold.
 *   3. Either lacks colour signature → strict Hamming <= min(2, hammingThresholdStrict).
 *
 * @param {{
 *   shaA?: string | null,
 *   shaB?: string | null,
 *   phashA?: string | null,
 *   phashB?: string | null,
 *   colorA?: string | null,
 *   colorB?: string | null,
 *   hammingThreshold?: number,
 *   hammingThresholdStrict?: number,
 *   colorThreshold?: number,
 * }} [params]
 * @returns {boolean}
 */
export function isDuplicateMatch({
  shaA,
  shaB,
  phashA,
  phashB,
  colorA,
  colorB,
  hammingThreshold = HAMMING_THRESHOLD,
  hammingThresholdStrict = HAMMING_THRESHOLD_STRICT,
  colorThreshold = COLOR_THRESHOLD,
} = {}) {
  if (shaA && shaB && shaA === shaB) return true;
  if (!phashA || !phashB) return false;
  const dist = hammingDistance(phashA, phashB);
  if (colorA && colorB) {
    return dist <= hammingThreshold && colorDistance(colorA, colorB) <= colorThreshold;
  }
  return dist <= Math.min(2, hammingThresholdStrict);
}

function _previewForFingerprint(fp) {
  if (!fp) return undefined;
  if (fp.uri) return fp.uri;
  if (fp._b64) return `data:${fp.file?.type || 'image/jpeg'};base64,${fp._b64}`;
  if (fp.base64) return `data:image/jpeg;base64,${fp.base64}`;
  return undefined;
}

/**
 * Find pre-flight duplicate matches within the upload batch (exact SHA-256)
 * AND against the locally-cached closet snapshot (colour-gated pHash + SHA-256).
 * Thumbnail chain keeps only `thumbnail_data_url || clean_image_url || null` (ADR-0023).
 *
 * @param {Array<Record<string, any>>} fingerprints
 * @param {Array<Record<string, any>>} closetItems
 * @returns {{ matches: Array<Record<string, any>> }}
 */
export function findDuplicatesInCloset(fingerprints, closetItems) {
  if (!Array.isArray(fingerprints) || fingerprints.length === 0) {
    return { matches: [] };
  }

  const matches = [];
  const seen = new Set();

  // Pass 1: exact SHA-256 duplicates within the incoming upload batch itself.
  const batchSurvivors = [];
  for (let i = 0; i < fingerprints.length; i++) {
    const p = fingerprints[i];
    if (!p) continue;

    let batchDupOf = null;
    for (const prevFp of batchSurvivors) {
      if (p.sha256 && prevFp.sha256 && p.sha256 === prevFp.sha256) {
        batchDupOf = prevFp;
        break;
      }
    }

    if (batchDupOf) {
      const key = `${p.sha256 || ''}|${p.phash || ''}`;
      if (!seen.has(key)) {
        seen.add(key);
        const matchKey = p.sha256 || p.phash || `${p.filename || 'batch'}_${i}`;
        matches.push({
          sha256: p.sha256 || null,
          phash: p.phash || null,
          filename: p.filename || null,
          size_bytes: typeof p.size_bytes === 'number' ? p.size_bytes : null,
          matchKey,
          previewUrl: _previewForFingerprint(p),
          existing: {
            id: `batch-${batchDupOf.filename || 'dup'}`,
            title: `Duplicate of ${batchDupOf.filename || 'another uploaded photo'}`,
            item_type: 'Batch Photo',
            thumbnail_data_url: _previewForFingerprint(batchDupOf) || null,
            is_duplicate: false,
          },
        });
      }
    } else {
      batchSurvivors.push(p);
    }
  }

  // Pass 2: check survivors against existing closet items.
  const items = Array.isArray(closetItems) ? closetItems : [];
  const candidates = items.filter((it) => it && (it.source_sha256 || it.source_phash));

  if (candidates.length > 0) {
    const bySha = new Map();
    for (const it of candidates) {
      if (it.source_sha256) bySha.set(it.source_sha256, it);
    }

    for (const p of batchSurvivors) {
      let existing = null;
      if (p.sha256 && bySha.has(p.sha256)) {
        existing = bySha.get(p.sha256);
      }

      if (!existing && p.phash) {
        let bestDist = HAMMING_THRESHOLD + 1;
        for (const it of candidates) {
          if (
            !isDuplicateMatch({
              shaA: p.sha256,
              shaB: it.source_sha256,
              phashA: p.phash,
              phashB: it.source_phash,
              colorA: p.color_sig,
              colorB: it.source_color_sig,
            })
          ) {
            continue;
          }
          const d = hammingDistance(p.phash, it.source_phash);
          if (d < bestDist) {
            bestDist = d;
            existing = it;
          }
        }
      }

      if (!existing) continue;

      const key = `${p.sha256 || ''}|${p.phash || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const matchKey = p.sha256 || p.phash || `${p.filename || 'upload'}_${existing.id}`;
      matches.push({
        sha256: p.sha256 || null,
        phash: p.phash || null,
        filename: p.filename || null,
        size_bytes: typeof p.size_bytes === 'number' ? p.size_bytes : null,
        matchKey,
        previewUrl: _previewForFingerprint(p),
        existing: {
          id: existing.id,
          title: existing.title || existing.name || 'Existing item',
          item_type: existing.item_type || null,
          sub_category: existing.sub_category || null,
          color: existing.color || null,
          thumbnail_data_url: existing.thumbnail_data_url || existing.clean_image_url || null,
          is_duplicate: !!existing.is_duplicate,
        },
      });
    }
  }

  return { matches };
}

export const __testables = {
  HAMMING_THRESHOLD,
  HAMMING_THRESHOLD_STRICT,
  COLOR_THRESHOLD,
  HAMMING_SENTINEL,
  COLOR_SENTINEL,
};
