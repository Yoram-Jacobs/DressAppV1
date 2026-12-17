/**
 * Centralised "best image" resolver for a ClosetItem document.
 *
 * Checks all possible image fields in priority order (background-free first):
 *   1. reconstruct_image_url / reconstructed_image_url ← AI-reconstructed background-free studio image
 *   2. clean_image_url        ← background-removed cutout (transparent PNG)
 *   3. cutout_url             ← segmented cutout
 *   4. segmented_image_url    ← alternative segmented form
 *   5. image_variants         ← AVIF/WebP transcoded variants
 *   6. original_image_url     ← original photo (may have background)
 *   7. image_url              ← generic image URL
 *   8. thumbnail_data_url     ← card thumbnail (has white card background — last resort)
 *   9. photo_url              ← legacy field
 *
 * NOTE: thumbnail_data_url is intentionally last because it contains the item
 * rendered on a white card background, which causes a white rectangle to appear
 * when overlaid on the avatar. All background-free sources are preferred first.
 */
export function getStoredViewPreference() {
  try {
    return localStorage.getItem('dressapp_preferred_image_view') || 'repaired';
  } catch {
    return 'repaired';
  }
}

export function setStoredViewPreference(view) {
  try {
    localStorage.setItem('dressapp_preferred_image_view', view);
  } catch {}
}

export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }

  const rawBackend = (process.env.REACT_APP_BACKEND_URL || '').trim().replace(/\/+$/, '');
  const isLocal = typeof window !== 'undefined' && window.location?.hostname
    ? ['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(window.location.hostname)
    : false;
  const backendBase = rawBackend || (isLocal ? 'http://localhost:8001' : '');

  if (url.startsWith('http://') || url.startsWith('https://')) {
    if (backendBase && (url.includes('localhost:8001/static/') || url.includes('127.0.0.1:8001/static/') || url.includes('localhost:3000/static/') || url.includes('127.0.0.1:3000/static/'))) {
      const pathPart = url.split('/static/')[1];
      return `${backendBase}/static/${pathPart}`;
    }
    return url;
  }

  const clean = url.startsWith('/') ? url.slice(1) : url;
  if (clean.startsWith('static/')) {
    return backendBase ? `${backendBase}/${clean}` : `/${clean}`;
  }
  if (clean.startsWith('uploads/') || clean.startsWith('items/')) {
    const fullUploadsPath = clean.startsWith('uploads/') ? clean : `uploads/${clean}`;
    return backendBase ? `${backendBase}/static/${fullUploadsPath}` : `/static/${fullUploadsPath}`;
  }

  return url;
}

export function bestImageUrl(item, opts = {}) {
  if (!item) return null;

  // Determine effective view mode:
  // Item preference > explicit opts.viewMode > global stored preference > default 'repaired'
  const itemPref = item.preferred_image_view || item.preferred_view;
  const itemMode = itemPref
    ? (itemPref === 'clean' || itemPref === 'original' ? 'original' : 'repaired')
    : undefined;

  const viewMode = opts.viewMode || (opts.skipReconstruction ? 'original' : (itemMode || (opts.useStoredPreference ? getStoredViewPreference() : 'repaired')));

  let resolved = null;
  const reconUrl = item.reconstructed_image_url || item.reconstruct_image_url;

  // 1. AI-reconstructed image (background-free studio quality)
  if (viewMode !== 'original' && !opts.skipReconstruction) {
    if (item.reconstructed_image_url) resolved = item.reconstructed_image_url;
    else if (item.reconstruct_image_url) resolved = item.reconstruct_image_url;
  }

  // 2. Background-free clean cutout (Original crop)
  if (!resolved) {
    if (viewMode === 'original' || opts.skipReconstruction) {
      if (item.clean_image_url && item.clean_image_url !== reconUrl) {
        resolved = item.clean_image_url;
      } else if (item.image_variants?.webp?.large) {
        resolved = item.image_variants.webp.large;
      } else if (item.image_variants?.webp?.medium) {
        resolved = item.image_variants.webp.medium;
      } else if (item.image_variants?.original) {
        resolved = item.image_variants.original;
      } else if (item.cutout_url && item.cutout_url !== reconUrl) {
        resolved = item.cutout_url;
      } else if (item.segmented_image_url && item.segmented_image_url !== reconUrl) {
        resolved = item.segmented_image_url;
      } else if (item.clean_image_url) {
        resolved = item.clean_image_url;
      }
    } else {
      if (item.clean_image_url) resolved = item.clean_image_url;
    }
  }

  // 3. Segmented / cutout forms
  if (!resolved && item.cutout_url) resolved = item.cutout_url;
  if (!resolved && item.segmented_image_url) resolved = item.segmented_image_url;

  // 4. Listing images array
  if (!resolved && Array.isArray(item.images) && item.images.length > 0 && typeof item.images[0] === 'string' && item.images[0]) {
    resolved = item.images[0];
  }

  // 5. Dynamic Transcoding Variants (AVIF/WebP)
  if (!resolved && item.image_variants) {
    if (item.image_variants.avif?.medium) resolved = item.image_variants.avif.medium;
    else if (item.image_variants.webp?.medium) resolved = item.image_variants.webp.medium;
    else if (item.image_variants.original) resolved = item.image_variants.original;
  }

  // 6. Raw originals / generic image URL
  if (!resolved && item.original_image_url) resolved = item.original_image_url;
  if (!resolved && item.image_url) resolved = item.image_url;

  // 7. Thumbnail (has white card background)
  if (!resolved && item.thumbnail_data_url) resolved = item.thumbnail_data_url;

  if (!resolved && item.photo_url) resolved = item.photo_url;

  return resolveMediaUrl(resolved);
}

/**
 * Returns true when the backend is still running its rembg matte.
 */
export function isCleanImagePending(item) {
  return !!(item && item.clean_image_status === 'pending');
}

/**
 * Resolves the effective background-free or overlay-optimized garment URL.
 * Prioritizes pre-fitted avatar_overlay_url for catalog/onboarding staples
 * (which are tightly cropped with 0% padding) and falls back to bestImageUrl.
 */
export function resolveEffectiveGarmentUrl(garment) {
  if (!garment) return '';
  if (garment.avatar_overlay_url) {
    return resolveMediaUrl(garment.avatar_overlay_url);
  }
  if (garment.rawItem?.avatar_overlay_url) {
    return resolveMediaUrl(garment.rawItem.avatar_overlay_url);
  }
  const rawUrl = String(
    garment.url ||
    garment.image_url ||
    garment.clean_image_url ||
    garment.rawItem?.image_url ||
    garment.rawItem?.clean_image_url ||
    ''
  );

  const candidateId =
    garment.template_id ||
    garment.starter_template_id ||
    garment.id ||
    garment.rawItem?.template_id ||
    garment.rawItem?.starter_template_id ||
    garment.rawItem?.id;

  if (candidateId) {
    const id = String(candidateId).replace(/_cutout$/i, '');
    if (/^[wm]_[a-z0-9_]+$/i.test(id)) {
      return `/assets/onboarding/${id}.png`;
    }
  }

  const match = rawUrl.match(/\/assets\/onboarding\/([a-z0-9_]+?)(?:_cutout)?\.(?:png|jpg|jpeg|webp)/i);
  if (match && match[1]) {
    const baseId = match[1].replace(/_cutout$/i, '');
    return `/assets/onboarding/${baseId}.png`;
  }

  const best = bestImageUrl(garment.rawItem || garment);
  return best || resolveMediaUrl(rawUrl);
}
