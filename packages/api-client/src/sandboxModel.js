/**
 * packages/api-client/src/sandboxModel.js
 *
 * Pure, cross-platform Style Sandbox model shared by Web (StyleSandbox.jsx)
 * and Mobile (StyleSandboxModal.tsx). Zero framework or runtime dependencies.
 */

import { resolveEffectiveCategoryKey } from './taxonomy.js';

const TOP_CATEGORIES = new Set([
  'top', 'tops', 'base_layer', 'baselayer', 'first_layer', 'inner_layer',
  'shirt', 'shirts', 't_shirt', 'tshirt', 'tshirts',
  'polo', 'sweater', 'sweaters', 'blouse', 'blouses', 'hoodie',
  'tank', 'tank_top', 'tanktop', 'crop_top', 'bralette', 'bralettes', 'sweatshirt',
  'cardigan', 'knitwear', 'topwear',
]);

const BOTTOM_CATEGORIES = new Set([
  'bottom', 'bottoms', 'pants', 'shorts', 'jeans', 'skirt', 'skirts',
  'trousers', 'joggers', 'leggings', 'sweatpants', 'chinos', 'slacks',
  'bottomwear',
]);

const SHOE_CATEGORIES = new Set([
  'footwear', 'shoes', 'shoe', 'sneakers', 'sneaker', 'boots', 'boot',
  'sandals', 'sandal', 'heels', 'heel', 'loafers', 'loafer', 'slides',
  'slippers', 'flats',
]);

const DRESS_CATEGORIES = new Set([
  'dress', 'dresses', 'jumpsuit', 'jumpsuits', 'suit', 'suits', 'overall',
  'overalls', 'full_body', 'full_body_suit', 'romper', 'gown',
]);

const OUTERWEAR_CATEGORIES = new Set([
  'outerwear', 'mid_layer', 'midlayer', 'middle_layer', 'insulating_layer',
  'outer_layer', 'outer_layer_/_shell', 'outer_layer_shell', 'outer_shell', 'shell', 'shell_layer',
  'jacket', 'jackets', 'coat', 'coats', 'blazer', 'blazers',
  'parka', 'overcoat', 'vest', 'waistcoat', 'gilet', 'سترة', 'جيليه', 'جليكت',
]);

const HEADWEAR_CATEGORIES = new Set([
  'hat', 'hats', 'cap', 'caps', 'beanie', 'headwear',
]);

const defaultGetImageUrl = (item) =>
  item?.clean_image_url ||
  item?.cutout_url ||
  item?.reconstructed_image_url ||
  (Array.isArray(item?.images) && item.images[0]) ||
  item?.image_url ||
  item?.thumbnail_data_url ||
  null;

const defaultResolveUrl = (url) => url || null;

const defaultDate = () => new Date().toISOString().split('T')[0];

export function normalizeSandboxCategory(cat) {
  const s = String(cat || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (TOP_CATEGORIES.has(s)) return 'top';
  if (BOTTOM_CATEGORIES.has(s)) return 'bottom';
  if (SHOE_CATEGORIES.has(s)) return 'shoes';
  if (DRESS_CATEGORIES.has(s)) return 'dress';
  if (OUTERWEAR_CATEGORIES.has(s)) return 'outerwear';
  if (HEADWEAR_CATEGORIES.has(s)) return 'headwear';
  return 'accessory';
}

/**
 * Resolves the canonical Sandbox slot for a garment while preserving `'mid_layer'`
 * so hoodies/sweaters/vests never collide with outer shells in completed looks,
 * saved payloads, or 3D handoff.
 */
export function resolveSandboxSlot(item, fallbackRole = null) {
  const base = normalizeSandboxCategory(fallbackRole || item?.category);
  if ((base === 'top' || base === 'outerwear') && item) {
    const eff = resolveEffectiveCategoryKey(item);
    if (eff === 'mid_layer') return 'mid_layer';
  }
  return base;
}

export function getListingSlotFlags(listingItem) {
  const listingNormCat = normalizeSandboxCategory(listingItem?.category);
  return {
    listingNormCat,
    isListingBaseTop: listingNormCat === 'top' || listingNormCat === 'dress',
    isListingOuterwear: listingNormCat === 'outerwear',
    isListingBottom: listingNormCat === 'bottom',
    isListingShoe: listingNormCat === 'shoes',
  };
}

export function getDefaultSandboxTab(listingItem, { pluralKeys = true } = {}) {
  const { isListingBaseTop, isListingBottom, isListingShoe } = getListingSlotFlags(listingItem);
  if (!isListingBaseTop) return pluralKeys ? 'tops' : 'top';
  if (!isListingBottom) return pluralKeys ? 'bottoms' : 'bottom';
  if (!isListingShoe) return 'shoes';
  return 'outerwear';
}

export function categorizeClosetForSandbox(items = []) {
  const list = Array.isArray(items) ? items : [];
  const tops = [];
  const midLayers = [];
  const outerwear = [];
  const bottoms = [];
  const shoes = [];

  for (const it of list) {
    if (!it) continue;
    const norm = normalizeSandboxCategory(it?.category);
    if (norm === 'bottom') {
      bottoms.push(it);
    } else if (norm === 'shoes') {
      shoes.push(it);
    } else if (norm === 'dress') {
      tops.push(it);
    } else if (norm === 'top' || norm === 'outerwear') {
      const eff = resolveEffectiveCategoryKey(it);
      if (eff === 'mid_layer') {
        midLayers.push(it);
      } else if (eff === 'outer_layer' || norm === 'outerwear') {
        outerwear.push(it);
      } else {
        tops.push(it);
      }
    }
  }

  return { tops, midLayers, outerwear, bottoms, shoes };
}

/**
 * @param {object} [params]
 * @param {any} [params.listingItem]
 * @param {any} [params.selectedTop]
 * @param {any} [params.selectedMidLayer]
 * @param {any} [params.selectedOuterwear]
 * @param {any} [params.selectedBottom]
 * @param {any} [params.selectedShoe]
 * @param {(item: any) => any} [params.getImageUrl]
 * @param {boolean} [params.includeFullItem]
 */
export function buildManualPiecesMap({
  listingItem = null,
  selectedTop = null,
  selectedMidLayer = null,
  selectedOuterwear = null,
  selectedBottom = null,
  selectedShoe = null,
  getImageUrl = defaultGetImageUrl,
  includeFullItem = false,
} = {}) {
  const map = {};
  const addSlot = (slot, item, extra = {}) => {
    if (!item) return;
    const img = getImageUrl(item);
    const entry = {
      ...(includeFullItem ? item : {}),
      id: item.id,
      url: img,
      title: item.title || item.name,
      category: item.category || slot,
      role: slot,
      ...extra,
    };
    if (includeFullItem) {
      entry.image_url = img;
    }
    map[slot] = entry;
  };

  if (selectedTop) {
    const slot = normalizeSandboxCategory(selectedTop.category) === 'dress' ? 'dress' : 'top';
    addSlot(slot, selectedTop);
  }
  const listingSlot = listingItem ? normalizeSandboxCategory(listingItem.category) : null;
  const hasOuterSlotOccupied = Boolean(selectedOuterwear || listingSlot === 'outerwear');
  if (selectedMidLayer) {
    // Keep mid-layer in its own slot whenever outerwear (or an outerwear listing) occupies 'outerwear'
    // so neither piece overwrites the other.
    addSlot(hasOuterSlotOccupied ? 'mid_layer' : 'outerwear', selectedMidLayer);
  }
  if (selectedOuterwear) addSlot('outerwear', selectedOuterwear);
  if (selectedBottom) addSlot('bottom', selectedBottom);
  if (selectedShoe) addSlot('shoes', selectedShoe);
  if (listingItem) {
    addSlot(listingSlot, listingItem, { is_listing: true });
  }
  return map;
}

/**
 * @param {object} [params]
 * @param {any} [params.listingItem]
 * @param {any} [params.selectedTop]
 * @param {any} [params.selectedMidLayer]
 * @param {any} [params.selectedOuterwear]
 * @param {any} [params.selectedBottom]
 * @param {any} [params.selectedShoe]
 * @param {(() => void) | null} [params.onClearTop]
 * @param {(() => void) | null} [params.onClearMidLayer]
 * @param {(() => void) | null} [params.onClearOuterwear]
 * @param {(() => void) | null} [params.onClearBottom]
 * @param {(() => void) | null} [params.onClearShoe]
 */
export function buildManualSelectedPieces({
  listingItem = null,
  selectedTop = null,
  selectedMidLayer = null,
  selectedOuterwear = null,
  selectedBottom = null,
  selectedShoe = null,
  onClearTop = null,
  onClearMidLayer = null,
  onClearOuterwear = null,
  onClearBottom = null,
  onClearShoe = null,
} = {}) {
  const arr = [];
  if (listingItem) {
    arr.push({
      item: listingItem,
      isListing: true,
      label: listingItem.title || listingItem.name || 'Listing',
      onRemove: null,
    });
  }
  if (selectedTop) {
    arr.push({
      item: selectedTop,
      isListing: false,
      label: selectedTop.title || selectedTop.name || 'Top',
      onRemove: onClearTop,
    });
  }
  if (selectedMidLayer) {
    arr.push({
      item: selectedMidLayer,
      isListing: false,
      label: selectedMidLayer.title || selectedMidLayer.name || 'Mid Layer',
      onRemove: onClearMidLayer,
    });
  }
  if (selectedOuterwear) {
    arr.push({
      item: selectedOuterwear,
      isListing: false,
      label: selectedOuterwear.title || selectedOuterwear.name || 'Outerwear',
      onRemove: onClearOuterwear,
    });
  }
  if (selectedBottom) {
    arr.push({
      item: selectedBottom,
      isListing: false,
      label: selectedBottom.title || selectedBottom.name || 'Bottom',
      onRemove: onClearBottom,
    });
  }
  if (selectedShoe) {
    arr.push({
      item: selectedShoe,
      isListing: false,
      label: selectedShoe.title || selectedShoe.name || 'Shoes',
      onRemove: onClearShoe,
    });
  }
  return arr;
}

export function extractSandboxColors(selectedPieces = []) {
  const res = [];
  (selectedPieces || []).forEach(({ item }) => {
    const firstCol = Array.isArray(item?.colors) ? item.colors[0] : null;
    const colName = item?.color || (typeof firstCol === 'string' ? firstCol : firstCol?.name);
    if (colName && !res.some((r) => r.name.toLowerCase() === String(colName).toLowerCase())) {
      res.push({ name: String(colName) });
    }
  });
  return res;
}

export function resolveCompletedLookPieces(
  look,
  closetItems = [],
  listingItem = null,
  { getImageUrl = defaultGetImageUrl, resolveUrl = defaultResolveUrl } = {}
) {
  if (!look) return [];
  const items = Array.isArray(closetItems) ? closetItems : [];
  const list = [];
  const seenIds = new Set();

  if (listingItem) {
    if (listingItem.id != null) seenIds.add(String(listingItem.id));
    list.push({
      id: listingItem.id,
      title: listingItem.title || listingItem.name || 'Marketplace Item',
      role: resolveSandboxSlot(listingItem),
      category: listingItem.category,
      image_url: getImageUrl(listingItem),
      is_listing: true,
      price: listingItem.price,
    });
  }

  (look.items || []).forEach((it) => {
    const cid = it.closet_item_id || it.id;
    if (
      it.is_listing ||
      (listingItem && (cid === listingItem.id || it.title === listingItem.title))
    ) {
      return;
    }
    if (cid != null && seenIds.has(String(cid))) return;
    if (cid != null) seenIds.add(String(cid));

    const ci = items.find((x) => x.id === cid);
    const resolvedImg = it.image_url ? resolveUrl(it.image_url) || it.image_url : ci ? getImageUrl(ci) : null;
    list.push({
      id: cid,
      title: it.title || it.name || it.description || ci?.title || ci?.name || 'Garment',
      role: resolveSandboxSlot(ci || it, it.role || it.category || ci?.category),
      category: ci?.category || it.role,
      image_url: resolvedImg,
      is_listing: false,
    });
  });

  return list;
}

export function buildCompletedLookPiecesMap(
  look,
  closetItems = [],
  listingItem = null,
  { getImageUrl = defaultGetImageUrl, resolveUrl = defaultResolveUrl, includeFullItem = false } = {}
) {
  if (!look) return {};
  const items = Array.isArray(closetItems) ? closetItems : [];
  const map = {};

  (look.items || []).forEach((it) => {
    const ci = items.find((x) => x.id === it.closet_item_id);
    const slot = resolveSandboxSlot(
      it.is_listing && listingItem ? listingItem : (ci || it),
      it.role || it.category
    );
    const rawItImg = it.image_url ? resolveUrl(it.image_url) || it.image_url : null;
    const img = it.is_listing
      ? getImageUrl(listingItem) || rawItImg
      : rawItImg || (ci ? getImageUrl(ci) : null);

    const entry = {
      ...(includeFullItem && ci ? ci : {}),
      id: it.closet_item_id || it.id || (it.is_listing ? listingItem?.id : null),
      url: img,
      title: it.title || it.name || it.description || (includeFullItem ? ci?.title || ci?.name : undefined),
      is_listing: Boolean(it.is_listing),
      role: slot,
    };
    if (includeFullItem) {
      entry.image_url = img;
      entry.category = it.category || ci?.category || slot;
    }
    map[slot] = entry;
  });

  if (listingItem) {
    const listingSlot = resolveSandboxSlot(listingItem);
    if (!map[listingSlot] || !map[listingSlot].is_listing) {
      const listingImg = getImageUrl(listingItem);
      const entry = {
        ...(includeFullItem ? listingItem : {}),
        id: listingItem.id,
        url: listingImg,
        title: listingItem.title || listingItem.name,
        is_listing: true,
        role: listingSlot,
      };
      if (includeFullItem) {
        entry.image_url = listingImg;
        entry.category = listingItem.category || listingSlot;
      }
      map[listingSlot] = entry;
    }
  }

  return map;
}

export function extractCompletedLookColors(
  look,
  resolvedItemsList = [],
  closetItems = [],
  listingItem = null
) {
  if (!look) return [];
  const items = Array.isArray(closetItems) ? closetItems : [];
  const res = [];
  if (Array.isArray(look.color_palette) && look.color_palette.length > 0) {
    look.color_palette.forEach((c) => {
      if (c && typeof c === 'string') {
        res.push({ name: c });
      }
    });
  }
  (resolvedItemsList || []).forEach((it) => {
    const ci = items.find((x) => x.id === it.id);
    const firstCol = Array.isArray(ci?.colors) ? ci.colors[0] : null;
    const firstColName = typeof firstCol === 'string' ? firstCol : firstCol?.name;
    const colName = ci?.color || firstColName || (it.is_listing ? listingItem?.color : null);
    if (colName && !res.some((r) => r.name.toLowerCase() === String(colName).toLowerCase())) {
      res.push({ name: String(colName) });
    }
  });
  return res;
}

/**
 * @param {object} [params]
 * @param {any} [params.listingItem]
 * @param {any} [params.selectedTop]
 * @param {any} [params.selectedMidLayer]
 * @param {any} [params.selectedOuterwear]
 * @param {any} [params.selectedBottom]
 * @param {any} [params.selectedShoe]
 * @param {number} [params.limit]
 */
export function buildCompleteOutfitRequest({
  listingItem = null,
  selectedTop = null,
  selectedMidLayer = null,
  selectedOuterwear = null,
  selectedBottom = null,
  selectedShoe = null,
  limit = 3,
} = {}) {
  const itemIds = [
    selectedTop?.id,
    selectedMidLayer?.id,
    selectedOuterwear?.id,
    selectedBottom?.id,
    selectedShoe?.id,
  ].filter(Boolean);
  return {
    listingId: listingItem?.id,
    itemIds,
    limit,
  };
}

/**
 * @param {object} [params]
 * @param {any} [params.listingItem]
 * @param {any[]} [params.manualSelectedPieces]
 * @param {string} [params.description]
 * @param {string} [params.date]
 * @param {(item: any) => any} [params.getImageUrl]
 */
export function buildManualLookSavePayload({
  listingItem = null,
  manualSelectedPieces = [],
  description = '2D Outfit Canvas preview · 0 AI credits',
  date,
  getImageUrl = defaultGetImageUrl,
} = {}) {
  const garments = (manualSelectedPieces || []).map(({ item, isListing }) => ({
    closet_item_id: isListing ? null : item.id,
    role: resolveSandboxSlot(item),
    title: item.title || item.name || 'Garment',
    image_url: getImageUrl(item) || null,
  }));
  return {
    name: `Look: ${listingItem?.title || 'Market Style'}`,
    description,
    source_workflow: 'outfit_canvas',
    garments,
    usage: {
      date: date || defaultDate(),
      time: '12:00',
      event_name: listingItem?.title || 'Style Sandbox Look',
    },
  };
}

/**
 * @param {object} [params]
 * @param {any} [params.look]
 * @param {any} [params.listingItem]
 * @param {any[]} [params.resolvedItemsList]
 * @param {string} [params.fallbackDescription]
 * @param {string} [params.date]
 */
export function buildCompletedLookSavePayload({
  look,
  listingItem = null,
  resolvedItemsList = [],
  fallbackDescription = 'AI-curated look incorporating marketplace listing with wardrobe.',
  date,
} = {}) {
  const garments = (resolvedItemsList || []).map((it) => ({
    closet_item_id: it.is_listing ? null : it.id,
    role: it.role || 'item',
    title: it.title,
    image_url: it.image_url || null,
  }));
  return {
    name: look?.name || `Look: ${listingItem?.title || 'Market Style'}`,
    description: look?.why || look?.rationale || fallbackDescription,
    source_workflow: 'complete_outfit',
    garments,
    usage: {
      date: date || defaultDate(),
      time: '12:00',
      event_name: look?.name || 'Complete The Look',
    },
  };
}

/**
 * @param {object} [params]
 * @param {any} [params.source]
 * @param {any} [params.listingItem]
 * @param {any[]} [params.manualSelectedPieces]
 * @param {any} [params.currentLook]
 * @param {any[]} [params.resolvedItemsList]
 * @param {any} [params.resultRationale]
 * @param {string} [params.fallbackSandboxTitle]
 * @param {string} [params.fallbackResultsTitle]
 * @param {(item: any) => any} [params.getImageUrl]
 */
export function buildSandbox3DOutfit({
  source,
  listingItem = null,
  manualSelectedPieces = [],
  currentLook = null,
  resolvedItemsList = [],
  resultRationale = null,
  fallbackSandboxTitle = 'Style Sandbox',
  fallbackResultsTitle = 'Complete The Look',
  getImageUrl = defaultGetImageUrl,
} = {}) {
  if (source === 'sandbox') {
    return {
      name: listingItem?.title || fallbackSandboxTitle,
      garments: (manualSelectedPieces || []).map(({ item, isListing }) => ({
        ...item,
        id: item.id,
        closet_item_id: item.closet_item_id || (isListing ? null : item.id),
        is_listing: isListing,
        role: resolveSandboxSlot(item),
        title: item.title || item.name,
        category: item.category,
        image_url: getImageUrl(item),
      })),
    };
  }
  return {
    name: currentLook?.name || fallbackResultsTitle,
    description: currentLook?.why || resultRationale,
    garments: resolvedItemsList,
  };
}
