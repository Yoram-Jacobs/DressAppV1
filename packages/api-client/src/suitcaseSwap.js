/**
 * packages/api-client/src/suitcaseSwap.js
 *
 * Pure, cross-platform Suitcase item swap helpers shared by Web and Mobile.
 * Zero framework dependencies.
 */

function normText(val) {
  return String(val || '').trim().toLowerCase();
}

export function matchesSuitcaseItem(entry, target) {
  if (!entry || !target) return false;
  const entryId = entry.closet_item_id || entry.id;
  const targetId = target.closet_item_id || target.id;
  if (entryId && targetId && String(entryId) === String(targetId)) {
    return true;
  }

  const entryLabel = normText(entry.title || entry.name || entry.description);
  const targetLabel = normText(target.title || target.name || target.description);
  if (entryLabel && targetLabel && entryLabel === targetLabel) {
    // Only fall back to label matching when neither side binds to a different closet ID
    const entryCid = entry.closet_item_id ? String(entry.closet_item_id) : '';
    const targetCid = target.closet_item_id ? String(target.closet_item_id) : '';
    if (!entryCid || !targetCid || entryCid === targetCid) {
      return true;
    }
  }
  return false;
}

export function buildChecklistEntryFromClosetItem(closetItem, { checked = false } = {}) {
  const id = String(closetItem.id || closetItem._id);
  return {
    id,
    title: closetItem.title || closetItem.name || 'Closet item',
    category: closetItem.category || 'other',
    checked: Boolean(checked),
    is_missing: false,
    recommendation_source: null,
    recommendation_url: null,
    thumbnail_data_url: closetItem.thumbnail_data_url || null,
    reconstructed_image_url: closetItem.reconstructed_image_url || null,
    clean_image_url: closetItem.clean_image_url || null,
    segmented_image_url: closetItem.segmented_image_url || null,
    original_image_url: closetItem.original_image_url || null,
  };
}

export function buildOutfitPieceFromClosetItem(closetItem, { fallbackRole = 'item' } = {}) {
  const id = String(closetItem.id || closetItem._id);
  const title = closetItem.title || closetItem.name || 'Garment';
  const img =
    closetItem.reconstructed_image_url ||
    closetItem.clean_image_url ||
    closetItem.image_url ||
    closetItem.thumbnail_data_url ||
    null;
  return {
    closet_item_id: id,
    id,
    role: fallbackRole || closetItem.category || 'item',
    name: title,
    title,
    description: title,
    category: closetItem.category || fallbackRole || 'item',
    status: 'closet',
    is_missing: false,
    image_url: img,
    clean_image_url: closetItem.clean_image_url || img,
    reconstructed_image_url: closetItem.reconstructed_image_url || null,
    thumbnail_data_url: closetItem.thumbnail_data_url || null,
  };
}

export function isItemStillUsedInOutfits(outfits = [], target) {
  if (!Array.isArray(outfits) || !target) return false;
  return outfits.some((outfit) => {
    if (!outfit) return false;
    const pieces = Array.isArray(outfit.items)
      ? outfit.items
      : Array.isArray(outfit.garments)
        ? outfit.garments
        : [];
    return pieces.some((p) => matchesSuitcaseItem(p, target));
  });
}

function replacePiecesInOutfit(outfit, matcherFn, newClosetItem) {
  if (!outfit) return outfit;
  let modified = false;
  const replaceList = (list) =>
    list.map((p, idx) => {
      if (p && matcherFn(p, idx)) {
        modified = true;
        return buildOutfitPieceFromClosetItem(newClosetItem, {
          fallbackRole: p.role || p.category || 'item',
        });
      }
      return p;
    });

  const next = { ...outfit };
  if (Array.isArray(outfit.items)) {
    next.items = replaceList(outfit.items);
  }
  if (Array.isArray(outfit.garments)) {
    next.garments = replaceList(outfit.garments);
  }
  if (modified) {
    delete next.aesthetic_evaluation;
  }
  return next;
}

/**
 * @param {{ packingList?: any[], outfits?: any[] }} [state]
 * @param {any} oldItem
 * @param {any} newClosetItem
 * @param {{ preserveChecked?: boolean }} [options]
 */
export function applySuitcaseChecklistSwap(
  { packingList = [], outfits = [] } = {},
  oldItem,
  newClosetItem,
  { preserveChecked = true } = {}
) {
  const newItemId = String(newClosetItem.id || newClosetItem._id);
  const replacedItemId = oldItem?.id || oldItem?.closet_item_id ? String(oldItem.id || oldItem.closet_item_id) : null;
  const wasChecked = Boolean(oldItem?.checked ?? oldItem?.is_packed ?? oldItem?.packed);
  const newEntry = buildChecklistEntryFromClosetItem(newClosetItem, {
    checked: preserveChecked ? wasChecked : false,
  });

  const nextPackingList = [];
  let replaced = false;
  let hasNewAlready = false;

  for (const entry of packingList || []) {
    if (!entry) continue;
    const entryId = String(entry.id || entry.closet_item_id || '');
    if (matchesSuitcaseItem(entry, oldItem)) {
      if (!replaced && !hasNewAlready) {
        nextPackingList.push(newEntry);
        replaced = true;
        hasNewAlready = true;
      }
      continue;
    }
    if (entryId === newItemId) {
      if (hasNewAlready) continue;
      hasNewAlready = true;
      nextPackingList.push(preserveChecked && wasChecked ? { ...entry, checked: true } : entry);
      continue;
    }
    nextPackingList.push(entry);
  }
  if (!replaced && !hasNewAlready) {
    nextPackingList.push(newEntry);
  }

  const nextOutfits = (outfits || []).map((outfit) =>
    replacePiecesInOutfit(outfit, (p) => matchesSuitcaseItem(p, oldItem), newClosetItem)
  );

  return {
    packing_list: nextPackingList,
    outfits: nextOutfits,
    replacedItemId,
    newItemId,
    wasChecked,
    removedOldFromSuitcase: true,
  };
}

/**
 * @param {{ packingList?: any[], outfits?: any[] }} [state]
 * @param {{ outfitIndex: number, pieceIndex: number, oldPiece: any }} target
 * @param {any} newClosetItem
 * @param {{ defaultChecked?: boolean }} [options]
 */
export function applySuitcaseOutfitPieceSwap(
  { packingList = [], outfits = [] } = {},
  { outfitIndex, pieceIndex, oldPiece },
  newClosetItem,
  { defaultChecked = false } = {}
) {
  const newItemId = String(newClosetItem.id || newClosetItem._id);
  const replacedItemId =
    oldPiece?.closet_item_id || oldPiece?.id
      ? String(oldPiece.closet_item_id || oldPiece.id)
      : null;

  const nextOutfits = (outfits || []).map((outfit, oIdx) => {
    if (oIdx !== outfitIndex || !outfit) return outfit;
    return replacePiecesInOutfit(outfit, (_p, pIdx) => pIdx === pieceIndex, newClosetItem);
  });

  const stillUsed = isItemStillUsedInOutfits(nextOutfits, oldPiece);
  const nextPackingList = [];
  let hasNewAlready = false;
  let replaced = false;

  if (!stillUsed) {
    for (const entry of packingList || []) {
      if (!entry) continue;
      const entryId = String(entry.id || entry.closet_item_id || '');
      if (matchesSuitcaseItem(entry, oldPiece)) {
        const entryChecked = Boolean(entry.checked ?? entry.is_packed ?? entry.packed);
        if (!replaced && !hasNewAlready) {
          nextPackingList.push(
            buildChecklistEntryFromClosetItem(newClosetItem, {
              checked: entryChecked || defaultChecked,
            })
          );
          replaced = true;
          hasNewAlready = true;
        }
        continue;
      }
      if (entryId === newItemId) {
        if (hasNewAlready) continue;
        hasNewAlready = true;
      }
      nextPackingList.push(entry);
    }
    if (!replaced && !hasNewAlready) {
      nextPackingList.push(
        buildChecklistEntryFromClosetItem(newClosetItem, { checked: defaultChecked })
      );
    }
  } else {
    for (const entry of packingList || []) {
      if (!entry) continue;
      if (String(entry.id || entry.closet_item_id || '') === newItemId) {
        hasNewAlready = true;
      }
      nextPackingList.push(entry);
    }
    if (!hasNewAlready) {
      nextPackingList.push(
        buildChecklistEntryFromClosetItem(newClosetItem, { checked: defaultChecked })
      );
    }
  }

  return {
    packing_list: nextPackingList,
    outfits: nextOutfits,
    updatedOutfit: nextOutfits[outfitIndex] || null,
    replacedItemId,
    newItemId,
    removedOldFromSuitcase: !stillUsed,
  };
}
