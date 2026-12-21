/**
 * packages/api-client/src/outfitComposition.js
 *
 * Pure, framework-free outfit composition module shared by Web and Mobile (ADR-0011, ADR-0015).
 * Owns multilingual slot resolution, piece hydration, proposal conversion, swap/layer mutations
 * (including lockedItemIds for Style Sandbox marketplace anchors), and save/update payload builders.
 */

import { resolveEffectiveCategoryKey, isMidLayerGarment as isMidLayerTaxonomy } from './taxonomy.js';

export const ACCESSORY_ROLES = new Set([
  'bag',
  'headwear',
  'hat',
  'belt',
  'scarf',
  'necktie',
  'tie',
  'watch',
  'glasses',
  'gloves',
  'earrings',
  'accessory',
]);

const PRIMARY_PROPOSAL_ROLES = new Set(['outerwear', 'dress', 'top', 'bottom', 'shoes']);

const MID_LAYER_PATTERN =
  /(hoodie|sweatshirt|sweater|cardigan|pullover|fleece|vest|jacket|coat|blazer|קפוצ'ון|סווטשירט|סוודר|קרדיגן|מעיל|בלייזר|ג'קט|ז'קט)/;

const defaultResolveUrl = (url) => url || '';
const defaultBestImage = (item) =>
  item?.reconstructed_image_url ||
  item?.clean_image_url ||
  item?.image_url ||
  item?.thumbnail_data_url ||
  '';
const defaultLocalizeItem = (item) => item;
const defaultFormatDate = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export function normalizeOutfitSlotRole(rawRole) {
  const low = String(rawRole || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (low === 'footwear' || low === 'shoe') return 'shoes';
  if (low === 'full_body' || low === 'one_piece' || low === 'jumpsuit') return 'dress';
  if (low === 'outer_layer' || low === 'mid_layer' || low === 'jacket' || low === 'coat') {
    return 'outerwear';
  }
  return low;
}

/**
 * Canonical multilingual garment-to-slot resolver shared by Mobile & Web views.
 * @param {string} [role]
 * @param {string} [category]
 * @param {string} [name]
 * @param {any} [closetItem]
 * @returns {string}
 */
export function resolveGarmentSlot(role, category, name, closetItem) {
  const cCat = String(closetItem?.category || '').toLowerCase().trim();
  const cSub = String(closetItem?.sub_category || closetItem?.subcategory || closetItem?.item_type || '').toLowerCase().trim();
  const r = String(role || category || '').toLowerCase().trim().replace(/[\s_-]+/g, '_');
  const n = `${name || ''} ${closetItem?.name || ''} ${closetItem?.title || ''}`.toLowerCase().trim();

  if (
    cCat.includes('footwear') || cCat.includes('shoe') || cSub.includes('shoe') || cSub.includes('sneaker') ||
    r.includes('shoe') || r.includes('footwear') || r.includes('sneaker') || r.includes('boot') || r.includes('sandal') || r.includes('heel') ||
    n.includes('shoes') || n.includes('sneakers') || n.includes('boots') || n.includes('sandals') || n.includes('heels') ||
    n.includes('נעליים') || n.includes('סניקרס') || n.includes('סנדלים') || n.includes('מגפיים') || n.includes('עקבים') || n.includes('כפכפים') ||
    n.includes('حذاء') || n.includes('أحذية') || n.includes('صندل') || n.includes('بوت')
  ) {
    return 'shoes';
  }

  if (
    cCat.includes('headwear') || cCat.includes('hat') || cSub.includes('hat') || cSub.includes('cap') ||
    r.includes('headwear') || r.includes('hat') || r.includes('cap') || r.includes('beanie') ||
    n.includes('hat') || n.includes('cap') || n.includes('beanie') || n.includes('bandana') || n.includes('beret') ||
    n.includes('כובע') || n.includes('בנדנה') || n.includes('קסקט') || n.includes('קובע') || n.includes('ברט') || n.includes('قبعة')
  ) {
    return 'headwear';
  }

  if (
    cCat.includes('glasses') || cCat.includes('eyewear') || cSub.includes('glasses') ||
    r.includes('glass') || r.includes('sunglass') || r.includes('eyewear') ||
    n.includes('glasses') || n.includes('sunglasses') || n.includes('משקפיים') || n.includes('משקפי שמש') || n.includes('نظارات')
  ) {
    return 'glasses';
  }

  if (
    cCat.includes('dress') || cCat.includes('gown') || cCat.includes('jumpsuit') || cSub.includes('dress') ||
    r.includes('dress') || r.includes('gown') || r.includes('jumpsuit') ||
    n.includes('dress') || n.includes('gown') || n.includes('jumpsuit') || n.includes('שמלה') || n.includes('אוברול') || n.includes('סרבל') || n.includes('فستان')
  ) {
    return 'dress';
  }

  if (
    cCat.includes('outerwear') || cCat.includes('jacket') || cCat.includes('coat') || cSub.includes('jacket') || cSub.includes('coat') ||
    r.includes('outerwear') || r.includes('jacket') || r.includes('coat') || r.includes('blazer') || r.includes('hoodie') || r.includes('cardigan') ||
    n.includes('jacket') || n.includes('coat') || n.includes('blazer') || n.includes('hoodie') || n.includes('cardigan') ||
    n.includes('מעיל') || n.includes("ז'קט") || n.includes("ג'קט") || n.includes('בלייזר') || n.includes('קרדיגן') || n.includes('סווטשירט') ||
    n.includes('سترة') || n.includes('معطف') || n.includes('جاكيت')
  ) {
    return 'outerwear';
  }

  if (
    cCat.includes('bottom') || cCat.includes('pant') || cCat.includes('short') || cSub.includes('pant') || cSub.includes('short') || cSub.includes('skirt') || cSub.includes('jean') ||
    r.includes('bottom') || r.includes('pant') || r.includes('short') || r.includes('jean') || r.includes('skirt') || r.includes('trouser') ||
    n.includes('pants') || n.includes('shorts') || n.includes('jeans') || n.includes('skirt') || n.includes('trousers') || n.includes('cargo') ||
    n.includes('מכנסיים') || n.includes('שורטס') || n.includes('חצאית') || n.includes('ברמודה') || n.includes("ג'ינס") || n.includes('טייץ') ||
    n.includes('بنطال') || n.includes('سروال') || n.includes('تنورة') || n.includes('شورت')
  ) {
    return 'bottom';
  }

  if (
    cCat.includes('belt') || cSub.includes('belt') || r.includes('belt') ||
    n.includes('belt') || n.includes('חגורה') || n.includes('חגורת') || n.includes('حزام')
  ) {
    return 'belt';
  }

  if (
    cCat.includes('bag') || cSub.includes('bag') || cSub.includes('tote') || cSub.includes('purse') ||
    r.includes('bag') || r.includes('purse') || r.includes('backpack') ||
    n.includes('bag') || n.includes('purse') || n.includes('backpack') || n.includes('tote') || n.includes('clutch') ||
    n.includes('תיק') || n.includes('תרמיל') || n.includes('ארנק') || n.includes('حقيبة')
  ) {
    return 'bag';
  }

  if (
    cCat.includes('top') || cCat.includes('shirt') || cSub.includes('shirt') || cSub.includes('tee') || cSub.includes('top') ||
    r.includes('top') || r.includes('upper') || r.includes('shirt') || r.includes('tee') || r.includes('blouse') || r.includes('polo') ||
    n.includes('shirt') || n.includes('tee') || n.includes('t-shirt') || n.includes('top') || n.includes('polo') || n.includes('blouse') || n.includes('tank') ||
    n.includes('חולצה') || n.includes('טי שירט') || n.includes('גופייה') || n.includes('פולו') || n.includes('סוודר') || n.includes('قميص') || n.includes('تي شيرت')
  ) {
    return 'top';
  }

  return 'accessory';
}

export function findClosetItem(closetItems = [], idOrGarment) {
  if (!Array.isArray(closetItems) || closetItems.length === 0 || !idOrGarment) return null;
  if (typeof idOrGarment === 'string') {
    return (
      closetItems.find((c) => c && (String(c.id) === idOrGarment || String(c._id) === idOrGarment)) ||
      null
    );
  }
  const cid = idOrGarment.closet_item_id || idOrGarment.id;
  if (cid) {
    const byId = closetItems.find(
      (c) => c && (String(c.id) === String(cid) || String(c._id) === String(cid))
    );
    if (byId) return byId;
  }
  if (idOrGarment.title) {
    return (
      closetItems.find(
        (c) => c && (c.title === idOrGarment.title || c.name === idOrGarment.title)
      ) || null
    );
  }
  return null;
}

export function isMidLayerGarment(item, closetItems = []) {
  const cid = String(item?.closet_item_id || item?.id || '');
  const cDoc = findClosetItem(closetItems, cid) || item;
  const txt = `${cDoc?.category || ''} ${cDoc?.sub_category || ''} ${cDoc?.item_type || ''} ${cDoc?.title || ''} ${cDoc?.name || ''}`.toLowerCase();
  return MID_LAYER_PATTERN.test(txt);
}

function unwrapGarments(garmentsOrOutfit) {
  if (Array.isArray(garmentsOrOutfit)) return garmentsOrOutfit;
  if (Array.isArray(garmentsOrOutfit?.garments) && garmentsOrOutfit.garments.length > 0) {
    return garmentsOrOutfit.garments;
  }
  if (Array.isArray(garmentsOrOutfit?.items)) return garmentsOrOutfit.items;
  return [];
}

/**
 * @param {any} garmentsOrOutfit
 * @param {any[]} [closetItems]
 * @param {{ resolveUrl?: (u: string) => string, bestImage?: (it: any) => string, localizeItem?: (it: any) => any }} [opts]
 */
export function hydrateOutfitPieces(garmentsOrOutfit, closetItems = [], opts = {}) {
  const { resolveUrl = defaultResolveUrl, bestImage = defaultBestImage, localizeItem = defaultLocalizeItem } = opts;
  const raw = unwrapGarments(garmentsOrOutfit);
  return raw.filter(Boolean).map((g) => {
    const matchedCi = findClosetItem(closetItems, g);
    const localized = localizeItem(matchedCi || g) || matchedCi || g;
    const cid = g.closet_item_id || g.id || matchedCi?.id || matchedCi?._id || '';
    const role = g.role || matchedCi?.category || g.category || 'item';
    const rawImg =
      (matchedCi ? bestImage(matchedCi) : null) ||
      bestImage(g) ||
      g.image_url ||
      g.clean_image_url ||
      g.thumbnail_data_url ||
      matchedCi?.image_url ||
      '';
    const imageUrl = resolveUrl(rawImg);
    const title =
      localized?.title ||
      localized?.name ||
      matchedCi?.title ||
      matchedCi?.name ||
      g.title ||
      g.name ||
      g.description ||
      'Garment';
    const name =
      localized?.name ||
      localized?.title ||
      matchedCi?.name ||
      matchedCi?.title ||
      g.name ||
      g.title ||
      g.description ||
      'Garment';
    return {
      ...g,
      id: cid,
      closet_item_id: cid,
      role,
      category: matchedCi?.category || g.category,
      sub_category: localized?.sub_category || matchedCi?.sub_category || g.sub_category,
      item_type: localized?.item_type || matchedCi?.item_type || g.item_type,
      color:
        g.color ||
        matchedCi?.color ||
        (Array.isArray(matchedCi?.colors) && matchedCi.colors[0]?.name) ||
        null,
      name,
      title,
      image_url: imageUrl,
      clean_image_url: matchedCi?.clean_image_url || g.clean_image_url || imageUrl,
      cutout_url: matchedCi?.cutout_url || g.cutout_url,
      segmented_image_url: matchedCi?.segmented_image_url || g.segmented_image_url,
      thumbnail_data_url: matchedCi?.thumbnail_data_url || g.thumbnail_data_url,
      reconstructed_image_url:
        matchedCi?.reconstructed_image_url ||
        matchedCi?.reconstruct_image_url ||
        g.reconstructed_image_url ||
        g.reconstruct_image_url ||
        null,
      original_image_url: matchedCi?.original_image_url || g.original_image_url,
      image_variants: matchedCi?.image_variants || g.image_variants,
      avatar_fit: matchedCi?.avatar_fit || g.avatar_fit || null,
      closetItem: matchedCi,
    };
  });
}

export function buildOutfitItemsMap(garmentsOrOutfit, closetItems = [], opts = {}) {
  const {
    indexedKeys = true,
    resolveUrl = defaultResolveUrl,
    bestImage = defaultBestImage,
    localizeItem = defaultLocalizeItem,
  } = opts;
  const pieces = hydrateOutfitPieces(garmentsOrOutfit, closetItems, {
    resolveUrl,
    bestImage,
    localizeItem,
  });
  const map = {};
  pieces.forEach((piece, idx) => {
    const key = indexedKeys ? `${piece.role}_${idx}` : piece.role || `item_${idx}`;
    const { closetItem, ...rest } = piece;
    map[key] = closetItem && !indexedKeys ? { ...closetItem, ...rest } : rest;
  });
  return map;
}

export function extractOutfitDetailColors(garmentsOrOutfit, closetItems = []) {
  const raw = unwrapGarments(garmentsOrOutfit);
  return raw
    .map((g) => {
      const ci = findClosetItem(closetItems, g);
      const name =
        g?.color || ci?.color || (Array.isArray(ci?.colors) && ci.colors[0]?.name) || null;
      return name ? { name } : null;
    })
    .filter(Boolean);
}

export function proposalToOutfit(prop, closetItems = [], opts = {}) {
  const {
    dateStr,
    formatDate = defaultFormatDate,
    resolveUrl = defaultResolveUrl,
    bestImage = defaultBestImage,
  } = opts;
  if (!prop) return null;
  const rawItems = prop.items || prop.garments || [];
  const targetDate = prop?.date || prop?.usage?.date || dateStr || formatDate(new Date());
  const outfitName = prop.outfit_name || prop.title || prop.name || 'Look of the Day';
  return {
    id: prop.id || `prop_${Date.now()}`,
    isDailyProposal: true,
    name: outfitName,
    title: outfitName,
    description:
      prop.description ||
      prop.why ||
      'Curated based on your style profile, weather conditions, and closet harmony.',
    prompt: prop.style_preference || 'casual',
    source_workflow: 'scheduled',
    garments: rawItems.map((it) => {
      const cid = it.closet_item_id || it.id;
      const ci = findClosetItem(closetItems, cid);
      return {
        closet_item_id: cid,
        role: it.role,
        title: it.name || it.title || it.description || ci?.title || ci?.name || 'Garment',
        image_url: resolveUrl(
          (ci ? bestImage(ci) : null) || it.image_url || it.clean_image_url || ci?.image_url || ''
        ),
      };
    }),
    items: rawItems,
    usage: {
      date: targetDate,
      time: '08:00',
    },
    harmony_score: prop.harmony_score || 94,
    aesthetic_evaluation: prop.aesthetic_evaluation || null,
    proposal_raw: prop,
  };
}

/**
 * Find the piece index to replace in an outfit array (respecting lockedItemIds).
 * @param {any[]} working
 * @param {string} normTarget
 * @param {any} replacementItem
 * @param {any} issue
 * @param {Record<string, any>} [opts]
 * @returns {number}
 */
export function resolveOutfitPieceIndex(working, normTarget, replacementItem, issue, opts = {}) {
  const { closetItems = [], detectAccessoryRoleFn = null, lockedItemIds = null } = opts;
  const locked = new Set((lockedItemIds || []).filter(Boolean).map(String));
  const isLocked = (g) => locked.has(String(g?.closet_item_id || g?.id || ''));

  const replacesId = replacementItem?.replaces_item_id
    ? String(replacementItem.replaces_item_id)
    : '';
  const affectedSet = new Set((issue?.affected_item_ids || []).map(String));

  let replaceIdx = -1;
  if (replacesId && !locked.has(replacesId)) {
    replaceIdx = working.findIndex(
      (g) => String(g.closet_item_id || g.id || '') === replacesId && !isLocked(g)
    );
  }
  if (replaceIdx === -1 && affectedSet.size > 0) {
    replaceIdx = working.findIndex(
      (g) => affectedSet.has(String(g.closet_item_id || g.id || '')) && !isLocked(g)
    );
  }
  if (replaceIdx === -1) {
    replaceIdx = working.findIndex((g) => {
      if (isLocked(g)) return false;
      const gNorm = normalizeOutfitSlotRole(g.role);
      if (gNorm === normTarget) return true;
      if (
        detectAccessoryRoleFn &&
        ACCESSORY_ROLES.has(normTarget) &&
        ACCESSORY_ROLES.has(gNorm)
      ) {
        const cid = String(g.closet_item_id || g.id || '');
        const cDoc = findClosetItem(closetItems, cid) || g;
        return detectAccessoryRoleFn(cDoc) === normTarget;
      }
      return false;
    });
  }
  return replaceIdx;
}

/**
 * Canonical outfit piece replacement mutation shared by Stylist, Planner, DailySuggestion,
 * VirtualTryOn, StyleSandbox (Web & Mobile), and Suitcase.
 * @param {any[]} currentGarments
 * @param {string} targetRole
 * @param {any} replacementItem
 * @param {Record<string, any>} [opts]
 */
export function replaceOutfitPiece(currentGarments = [], targetRole, replacementItem, opts = {}) {
  const {
    issue = null,
    closetItems = [],
    detectAccessoryRoleFn = null,
    lockedItemIds = null,
    resolveUrl = defaultResolveUrl,
    bestImage = defaultBestImage,
  } = opts;
  const repId = String(replacementItem?.closet_item_id || replacementItem?.id || '').trim();
  if (!repId) {
    return { nextGarments: currentGarments, newEntry: null, isBaseLayerAddition: false, replacedIndex: -1 };
  }

  const fullItem = findClosetItem(closetItems, repId);
  const normTarget = normalizeOutfitSlotRole(targetRole);
  const isBaseLayerAddition =
    replacementItem?.action_type === 'add' ||
    issue?.code === 'missing_base_layer' ||
    issue?.code === 'wool_without_base_layer';

  const newEntry = {
    id: repId,
    closet_item_id: repId,
    role: normTarget || 'accessory',
    title: fullItem?.title || fullItem?.name || replacementItem?.name || 'Garment',
    image_url: resolveUrl(
      (fullItem ? bestImage(fullItem) : null) || replacementItem?.image_url || ''
    ),
  };

  const working = (currentGarments || []).map((g) => {
    const cid = String(g?.closet_item_id || g?.id || '');
    return {
      ...g,
      id: cid || g?.id,
      closet_item_id: cid || g?.closet_item_id,
      role: g?.role || 'item',
    };
  });

  let nextGarments;
  let replacedIndex = -1;
  if (isBaseLayerAddition && normTarget === 'top') {
    nextGarments = working
      .filter((g) => String(g.closet_item_id || g.id || '') !== repId)
      .map((g) => {
        if (normalizeOutfitSlotRole(g.role) === 'top' && isMidLayerGarment(g, closetItems)) {
          return { ...g, role: 'outerwear' };
        }
        return g;
      });
    nextGarments.push({ ...newEntry, role: 'top' });
  } else {
    replacedIndex = resolveOutfitPieceIndex(working, normTarget, replacementItem, issue, {
      closetItems,
      detectAccessoryRoleFn,
      lockedItemIds,
    });

    if (replacedIndex !== -1 && replacementItem?.action_type !== 'add') {
      nextGarments = working
        .map((g, idx) =>
          idx === replacedIndex ? { ...newEntry, role: normTarget || g.role } : g
        )
        .filter((g, idx, arr) => {
          const gid = String(g.closet_item_id || g.id || '');
          return !gid || arr.findIndex((x) => String(x.closet_item_id || x.id || '') === gid) === idx;
        });
    } else {
      nextGarments = working.filter((g) => String(g.closet_item_id || g.id || '') !== repId);
      nextGarments.push({ ...newEntry, role: normTarget || 'accessory' });
    }
  }

  return { nextGarments, newEntry, isBaseLayerAddition, replacedIndex };
}

export function filterCompatibleClosetCandidates(closetItems = [], targetRole, opts = {}) {
  const { excludeIds = [], detectAccessoryRoleFn = null } = opts;
  const normTarget = normalizeOutfitSlotRole(targetRole);
  const excluded = new Set((excludeIds || []).filter(Boolean).map(String));
  return (closetItems || []).filter((item) => {
    if (!item) return false;
    const cid = String(item.id || item._id || '');
    if (cid && excluded.has(cid)) return false;
    const itemRole = normalizeOutfitSlotRole(item.role || item.category);
    if (itemRole === normTarget) return true;
    if (detectAccessoryRoleFn && ACCESSORY_ROLES.has(normTarget) && ACCESSORY_ROLES.has(itemRole)) {
      return detectAccessoryRoleFn(item) === normTarget;
    }
    if (normTarget === 'accessory' && ACCESSORY_ROLES.has(itemRole)) return true;
    return false;
  });
}

export function buildOutfitSavePayload(opts = {}) {
  const {
    name,
    description = '',
    sourceWorkflow = 'scheduled',
    prompt = 'casual',
    items = [],
    closetItems = [],
    date,
    time = '08:00',
    location = null,
    eventName = null,
    isFallback = false,
    includeImageUrl = true,
    resolveUrl = defaultResolveUrl,
    bestImage = defaultBestImage,
  } = opts;
  const garments = (items || []).filter(Boolean).map((entry) => {
    const it = entry.item ? entry.item : entry;
    const cid = it.closet_item_id || it.id;
    const ci = findClosetItem(closetItems, cid);
    const garment = {
      closet_item_id: cid,
      role: entry.role || it.role,
      title: it.name || it.title || it.description || ci?.title || ci?.name || 'Garment',
    };
    if (includeImageUrl) {
      garment.image_url = resolveUrl(
        (ci ? bestImage(ci) : null) ||
          bestImage(it) ||
          it.image_url ||
          it.clean_image_url ||
          ci?.image_url ||
          ''
      );
    }
    return garment;
  });

  const payload = {
    name,
    source_workflow: sourceWorkflow,
    prompt,
    garments,
    usage: {
      date: date || defaultFormatDate(new Date()),
      time,
      location,
      event_name: eventName,
    },
    is_fallback: Boolean(isFallback),
  };
  if (description !== undefined && description !== null) {
    payload.description = description;
  }
  return payload;
}

export function buildDailyProposalUpdatePayload(garments = [], { title, description } = {}) {
  const items = (garments || []).filter(Boolean).map((entry) => {
    const it = entry.item ? entry.item : entry;
    const cid = it.closet_item_id || it.id;
    const norm = normalizeOutfitSlotRole(entry.role || it.role);
    return {
      id: cid,
      closet_item_id: cid,
      role: PRIMARY_PROPOSAL_ROLES.has(norm) ? norm : 'accessory',
    };
  });
  const payload = {
    items,
    title: title || undefined,
  };
  if (description !== undefined && description !== null) {
    payload.description = description;
  }
  return payload;
}

const _DRAFT_LAYER_ORDER = {
  bottom: 10,
  dress: 15,
  top: 20,
  outerwear_mid: 30,
  outerwear_shell: 35,
  shoes: 40,
  headwear: 50,
  glasses: 51,
  earrings: 52,
  scarf: 53,
  belt: 54,
  watch: 55,
  gloves: 56,
  bag: 57,
  accessory: 58,
};

function _draftSortOrder(entry) {
  const role = String(entry?.role || '').toLowerCase();
  if (role === 'outerwear') {
    return isMidLayerTaxonomy(entry) ? _DRAFT_LAYER_ORDER.outerwear_mid : _DRAFT_LAYER_ORDER.outerwear_shell;
  }
  return _DRAFT_LAYER_ORDER[role] ?? 60;
}

/**
 * Append a closet item to an outfit draft without replacing existing pieces in the same slot
 * (cold-weather layering allows multiple Base Layers, Bottoms, Mid Layers, Outer Shells, etc.).
 * Deduplicates strictly by exact `closet_item_id` / `id`.
 * Keeps Mid Layer items ordered before Outer Layer / Shell items within `outerwear`.
 */
export function addGarmentToDraft(garments = [], closetItem, opts = {}) {
  const {
    bestImage = defaultBestImage,
    resolveUrl = defaultResolveUrl,
    detectAccessoryRoleFn = null,
  } = opts;
  const list = Array.isArray(garments) ? garments.filter(Boolean) : [];
  if (!closetItem) {
    return { nextGarments: [...list], added: false, entry: null };
  }
  const cid = String(closetItem.closet_item_id || closetItem.id || closetItem._id || '').trim();
  if (!cid) {
    return { nextGarments: [...list], added: false, entry: null };
  }
  if (list.some((g) => String(g?.closet_item_id || g?.id || '').trim() === cid)) {
    return { nextGarments: [...list], added: false, entry: null };
  }

  const eff = resolveEffectiveCategoryKey(closetItem);
  let role;
  if (eff === 'outer_layer' || eff === 'mid_layer') role = 'outerwear';
  else if (eff === 'base_layer') role = 'top';
  else if (eff === 'full_body' || eff === 'dress') role = 'dress';
  else if (eff === 'bottom') role = 'bottom';
  else if (eff === 'footwear' || eff === 'shoes') role = 'shoes';
  else if (detectAccessoryRoleFn) role = detectAccessoryRoleFn(closetItem);
  else role = resolveGarmentSlot(closetItem.role, closetItem.category, closetItem.name || closetItem.title, closetItem);

  const rawImg = bestImage(closetItem) || closetItem.clean_image_url || closetItem.image_url || '';
  const resolvedImg = resolveUrl(rawImg);
  const displayName = closetItem.title || closetItem.name || 'Garment';
  const entry = {
    closet_item_id: cid,
    id: cid,
    role,
    category: closetItem.category || role,
    sub_category: closetItem.sub_category || closetItem.subcategory || '',
    item_type: closetItem.item_type || '',
    title: displayName,
    name: closetItem.name || displayName,
    image_url: resolvedImg,
    clean_image_url: resolveUrl(closetItem.clean_image_url || rawImg),
    color:
      closetItem.color ||
      (Array.isArray(closetItem.colors) && (typeof closetItem.colors[0] === 'string' ? closetItem.colors[0] : closetItem.colors[0]?.name)) ||
      null,
  };

  // Append without replacing any existing piece in the same slot; if adding a Mid Layer
  // while an Outer Layer / Shell is already present, place Mid Layer before Outer Shell for 3D layering.
  const nextGarments = [...list];
  if (role === 'outerwear' && isMidLayerTaxonomy(entry)) {
    const firstShellIdx = nextGarments.findIndex(
      (g) => String(g?.role || '').toLowerCase() === 'outerwear' && !isMidLayerTaxonomy(g)
    );
    if (firstShellIdx !== -1) {
      nextGarments.splice(firstShellIdx, 0, entry);
      return { nextGarments, added: true, entry };
    }
  }
  nextGarments.push(entry);
  // Ensure existing mid-layers never sit after an outer shell if a shell was appended before a mid-layer
  if (role === 'outerwear' && !isMidLayerTaxonomy(entry)) {
    const lastMidIdx = nextGarments.reduce(
      (acc, g, idx) => (String(g?.role || '').toLowerCase() === 'outerwear' && isMidLayerTaxonomy(g) ? idx : acc),
      -1
    );
    const selfIdx = nextGarments.length - 1;
    if (lastMidIdx > selfIdx) {
      nextGarments.sort((a, b) => _draftSortOrder(a) - _draftSortOrder(b));
    }
  }
  return { nextGarments, added: true, entry };
}

/**
 * Remove one or more garments from an outfit draft by index or `pieceKey` (`"${idx}:..."`).
 * Guarantees at least 1 garment remains in the outfit.
 */
export function removeGarmentsFromDraft(garments = [], indicesOrKeys = []) {
  const list = Array.isArray(garments) ? garments.filter(Boolean) : [];
  if (list.length === 0) {
    return { nextGarments: [], removedCount: 0, blockedLastItem: true };
  }
  const indexSet = new Set();
  const iterable = indicesOrKeys instanceof Set ? Array.from(indicesOrKeys) : (Array.isArray(indicesOrKeys) ? indicesOrKeys : [indicesOrKeys]);
  iterable.forEach((val) => {
    if (typeof val === 'number' && Number.isInteger(val)) {
      indexSet.add(val);
    } else if (typeof val === 'string') {
      const parsed = parseInt(val.split(':')[0], 10);
      if (Number.isInteger(parsed)) indexSet.add(parsed);
    }
  });
  if (indexSet.size === 0) {
    return { nextGarments: [...list], removedCount: 0, blockedLastItem: false };
  }
  const nextGarments = list.filter((_, idx) => !indexSet.has(idx));
  if (nextGarments.length === 0) {
    return { nextGarments: [...list], removedCount: 0, blockedLastItem: true };
  }
  return {
    nextGarments,
    removedCount: list.length - nextGarments.length,
    blockedLastItem: false,
  };
}
