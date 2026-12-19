/**
 * Pure, framework-free outfit composition module shared by Stylist, DressMeShuffler, and OutfitPlannerPane.
 */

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

const MID_LAYER_PATTERN = /(hoodie|sweatshirt|sweater|cardigan|pullover|fleece|vest|jacket|coat|blazer|קפוצ'ון|סווטשירט|סוודר|קרדיגן|מעיל|בלייזר|ג'קט|ז'קט)/;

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

export function hydrateOutfitPieces(
  garmentsOrOutfit,
  closetItems = [],
  { resolveUrl = defaultResolveUrl, bestImage = defaultBestImage, localizeItem = defaultLocalizeItem } = {}
) {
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

export function buildOutfitItemsMap(
  garmentsOrOutfit,
  closetItems = [],
  {
    indexedKeys = true,
    resolveUrl = defaultResolveUrl,
    bestImage = defaultBestImage,
    localizeItem = defaultLocalizeItem,
  } = {}
) {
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

export function proposalToOutfit(
  prop,
  closetItems = [],
  {
    dateStr,
    formatDate = defaultFormatDate,
    resolveUrl = defaultResolveUrl,
    bestImage = defaultBestImage,
  } = {}
) {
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

export function replaceOutfitPiece(
  currentGarments = [],
  targetRole,
  replacementItem,
  {
    issue = null,
    closetItems = [],
    detectAccessoryRoleFn = null,
    resolveUrl = defaultResolveUrl,
    bestImage = defaultBestImage,
  } = {}
) {
  const repId = String(replacementItem?.closet_item_id || replacementItem?.id || '').trim();
  if (!repId) {
    return { nextGarments: currentGarments, newEntry: null, isBaseLayerAddition: false };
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
    const replacesId = replacementItem?.replaces_item_id
      ? String(replacementItem.replaces_item_id)
      : '';
    const affectedSet = new Set((issue?.affected_item_ids || []).map(String));
    let replaceIdx = -1;
    if (replacesId) {
      replaceIdx = working.findIndex(
        (g) => String(g.closet_item_id || g.id || '') === replacesId
      );
    }
    if (replaceIdx === -1 && affectedSet.size > 0) {
      replaceIdx = working.findIndex((g) =>
        affectedSet.has(String(g.closet_item_id || g.id || ''))
      );
    }
    if (replaceIdx === -1) {
      replaceIdx = working.findIndex((g) => {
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

    if (replaceIdx !== -1 && replacementItem?.action_type !== 'add') {
      nextGarments = working
        .map((g, idx) =>
          idx === replaceIdx ? { ...newEntry, role: normTarget || g.role } : g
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

  return { nextGarments, newEntry, isBaseLayerAddition };
}

export function filterCompatibleClosetCandidates(
  closetItems = [],
  targetRole,
  { excludeIds = [], detectAccessoryRoleFn = null } = {}
) {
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

export function buildOutfitSavePayload({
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
} = {}) {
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

export function buildDailyProposalUpdatePayload(garments = [], { title } = {}) {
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
  return {
    items,
    title: title || undefined,
  };
}
