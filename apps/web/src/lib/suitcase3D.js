/**
 * Helpers for mapping Suitcase outfits to AvatarViewer and DressingRoom3D props.
 */

export function buildSuitcaseOutfitItemsMap(
  outfit,
  closetItems = [],
  { findMatch, excludeRoles = [] } = {}
) {
  if (!outfit || !Array.isArray(outfit.items)) return {};
  const excluded = new Set(excludeRoles || []);
  const res = {};
  outfit.items.filter(Boolean).forEach((item, idx) => {
    const role = item.role || item.category || 'item';
    if (excluded.has(role)) return;
    const match = typeof findMatch === 'function' ? findMatch(item, closetItems) : null;
    if (!match) return;
    const key = `${role}_${idx}`;
    const resolvedId = match.id || item.closet_item_id || item.id;
    res[key] = {
      ...match,
      id: resolvedId,
      closet_item_id: resolvedId,
      role: item.role || match.role || match.category,
      category: match.category || item.category,
      name: match.name || match.title || item.name || item.title || item.description,
      title: match.title || match.name || item.title || item.name || item.description,
    };
  });
  return res;
}

export function buildSuitcase3DOutfit(
  outfit,
  closetItems = [],
  { findMatch, bestImage, fallbackTitle = 'Suitcase Outfit' } = {}
) {
  const outfitItems = buildSuitcaseOutfitItemsMap(outfit, closetItems, { findMatch });
  const pickImg = typeof bestImage === 'function'
    ? bestImage
    : (it) => it?.reconstructed_image_url || it?.clean_image_url || it?.image_url || it?.thumbnail_data_url || '';

  const garments = Object.values(outfitItems)
    .map((item) => {
      const imageUrl = pickImg(item) || '';
      if (!imageUrl) return null;
      return {
        id: item.id,
        closet_item_id: item.closet_item_id || item.id,
        role: item.role || item.category || 'item',
        category: item.category || item.role,
        title: item.title || item.name || 'Garment',
        image_url: imageUrl,
        clean_image_url: item.clean_image_url || imageUrl,
        reconstructed_image_url: item.reconstructed_image_url || null,
      };
    })
    .filter(Boolean);

  return {
    outfit: {
      id: outfit?.id || `suitcase-${outfit?.date || 'look'}-${outfit?.outfit_name || 'outfit'}`,
      name: outfit?.outfit_name || outfit?.name || fallbackTitle,
      description: outfit?.reasoning || outfit?.description || '',
      garments,
    },
    outfitItems,
    hasVisualItems: garments.length > 0,
  };
}
