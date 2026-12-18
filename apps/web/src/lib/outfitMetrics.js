function getOutfitGarments(outfit) {
  if (!outfit) return [];
  if (Array.isArray(outfit.garments) && outfit.garments.length > 0) {
    return outfit.garments;
  }
  if (Array.isArray(outfit.items)) {
    return outfit.items;
  }
  return [];
}

function findClosetItem(garment, closetItems = []) {
  const cid = garment?.closet_item_id || garment?.id;
  if (!cid || !Array.isArray(closetItems)) return null;
  return closetItems.find((it) => it && (it.id === cid || it._id === cid)) || null;
}

export function calculateOutfitValue(outfit, closetItems = []) {
  const rawGarments = getOutfitGarments(outfit);
  if (rawGarments.length === 0) return 0;

  let totalCents = 0;
  rawGarments.forEach((g) => {
    const item = findClosetItem(g, closetItems);
    if (item) {
      totalCents += item.purchase_price_cents || item.price_cents || 0;
    } else if (g) {
      totalCents += g.purchase_price_cents || g.price_cents || 0;
    }
  });
  return totalCents / 100;
}

export function determineOutfitStyle(outfit, closetItems = []) {
  const rawGarments = getOutfitGarments(outfit);
  if (rawGarments.length === 0) return 'Casual';

  const styles = [];
  rawGarments.forEach((g) => {
    const item = findClosetItem(g, closetItems);
    const dressCode = item?.dress_code || g?.dress_code;
    if (dressCode) {
      styles.push(dressCode);
    }
  });

  if (styles.length === 0) return 'Casual';

  const counts = {};
  styles.forEach((s) => {
    counts[s] = (counts[s] || 0) + 1;
  });
  const sorted = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);

  const style = sorted[0];
  return style.charAt(0).toUpperCase() + style.slice(1);
}

const METRIC_DIMENSIONS = ['color', 'pattern', 'fit', 'weather', 'event', 'location'];

/**
 * Extract canonical per-dimension evaluation metrics produced by backend
 * `evaluate_outfit_aesthetics`.
 */
export function extractEvaluationMetrics(evaluation) {
  const m = evaluation?.metrics;
  if (!m || typeof m !== 'object') return null;
  const out = {};
  for (const dim of METRIC_DIMENSIONS) {
    const val = Number(m[dim]);
    out[dim] = Number.isFinite(val) ? Math.max(0, Math.min(100, Math.round(val))) : 0;
  }
  const overall = Number(m.overall ?? evaluation?.harmony_score);
  out.overall = Number.isFinite(overall)
    ? Math.max(0, Math.min(100, Math.round(overall)))
    : Math.round(
        METRIC_DIMENSIONS.reduce((sum, dim) => sum + out[dim], 0) / METRIC_DIMENSIONS.length
      );
  return out;
}

export function calculateOverallMatchingGrade(metrics) {
  if (!metrics) return 0;
  if (Number.isFinite(metrics.overall)) {
    return Math.round(metrics.overall);
  }
  const sum = METRIC_DIMENSIONS.reduce((acc, dim) => acc + (Number(metrics[dim]) || 0), 0);
  return Math.round(sum / METRIC_DIMENSIONS.length);
}
