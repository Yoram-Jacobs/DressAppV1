/**
 * packages/api-client/src/sizePreferences.js
 *
 * Canonical user size-preference selector shared by Web and Mobile.
 * Used when pre-filling a newly scanned garment's size field or presenting
 * the buyer's profile size alongside a server fit verdict.
 */

export function deriveSizeFromPreferences(user, item) {
  if (!user) return '';
  const meas = user.body_measurements || user.measurements || {};
  const cat = String(item?.category || '').toLowerCase();
  const sub = String(item?.sub_category || '').toLowerCase();
  const type = String(item?.item_type || '').toLowerCase();
  const blob = `${sub} ${type}`;

  const pick = (...keys) => {
    for (const k of keys) {
      const v = meas[k];
      if (v != null && String(v).trim() !== '') return String(v).trim();
    }
    return '';
  };

  // Footwear → shoe size always wins, regardless of sub_category.
  if (
    cat === 'footwear' ||
    cat === 'shoes' ||
    cat === 'shoe' ||
    cat === 'נעליים' ||
    /shoe|sneaker|boot|sandal|heel|loafer|slide|slipper|footwear|נעל/.test(cat) ||
    /shoe|sneaker|boot|sandal|heel|loafer|slide|slipper|footwear|נעל/.test(blob)
  ) {
    return pick('shoe_size', 'shoe_size_eu', 'shoe_size_us', 'footwear_size');
  }

  // Underwear: bra for females (and bra-shaped items), otherwise shirt size.
  if (cat === 'underwear' || cat === 'הלבשה תחתונה' || /bra|bralette|lingerie|חזי/.test(blob)) {
    const sex = String(user?.sex || user?.gender || '').toLowerCase();
    if (/bra|bralette|חזי/.test(blob) || sex === 'female' || sex === 'women') {
      return pick('bra_size', 'shirt_size');
    }
    return pick('shirt_size');
  }

  // Full-body / dress-coded garments → dress_size first, fallback to shirt_size.
  if (
    cat === 'full body' ||
    cat === 'full_body' ||
    cat === 'dress' ||
    cat === 'dresses' ||
    cat === 'שמלה' ||
    /dress|jumpsuit|gown|kaftan|robe|שמלה/.test(blob)
  ) {
    return pick('dress_size', 'shirt_size');
  }

  // Skirts: dress_size is closest proxy, then pants_size / shirt_size.
  if (/skirt|חצאית/.test(blob)) {
    return pick('dress_size', 'pants_size', 'shirt_size');
  }

  // Bottoms (pants, jeans, shorts, …)
  if (
    cat === 'bottom' ||
    cat === 'bottoms' ||
    cat === 'מכנסיים' ||
    /pants|jeans|trouser|\bshorts\b|legging|מכנסי|ג'?ינס/.test(blob)
  ) {
    return pick('pants_size');
  }

  // Default: base layer / mid layer / outer layer — shirt_size.
  if (
    cat === 'base layer' ||
    cat === 'base_layer' ||
    cat === 'mid layer' ||
    cat === 'mid_layer' ||
    cat === 'outer layer / shell' ||
    cat === 'outer_layer' ||
    cat === 'top' ||
    cat === 'tops' ||
    cat === 'outerwear' ||
    cat === 'שכבת בסיס' ||
    cat === 'שכבת ביניים' ||
    cat === 'שכבה חיצונית / מעטפת' ||
    cat === 'חלק עליון' ||
    cat === 'עליונית' ||
    /shirt|tee|t-shirt|blouse|sweater|hoodie|jacket|coat|cardigan|blazer|חולצ|סוודר|ז'?קט|מעיל/.test(
      blob
    )
  ) {
    return pick('shirt_size');
  }

  return '';
}
