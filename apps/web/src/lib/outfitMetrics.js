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

export function calculateOutfitMetrics(outfit, closetItems = []) {
  if (!outfit) return null;

  const rawGarments = getOutfitGarments(outfit);

  const colors = rawGarments
    .map((g) => {
      const item = findClosetItem(g, closetItems);
      return g?.color || item?.color || item?.colors?.[0]?.name;
    })
    .filter(Boolean)
    .map((c) => String(c).toLowerCase());

  let colorScore = 80;
  if (colors.length <= 1) {
    colorScore = 95;
  } else {
    const neutrals = ['black', 'white', 'grey', 'gray', 'beige', 'navy', 'cream', 'charcoal'];
    const neutralCount = colors.filter((c) => neutrals.some((n) => c.includes(n))).length;
    if (neutralCount === colors.length) {
      colorScore = 98;
    } else if (neutralCount > 0) {
      colorScore = 90;
    } else {
      colorScore = 75;
    }
  }

  const patterns = rawGarments
    .map((g) => {
      const item = findClosetItem(g, closetItems);
      return g?.pattern || item?.pattern;
    })
    .filter(Boolean)
    .map((p) => String(p).toLowerCase());

  let patternScore = 95;
  const patternedCount = patterns.filter((p) => p !== 'solid' && p !== 'plain').length;
  if (patternedCount > 1) {
    patternScore = 65;
  } else if (patternedCount === 1) {
    patternScore = 88;
  }

  const sizes = rawGarments
    .map((g) => {
      const item = findClosetItem(g, closetItems);
      return g?.size || item?.size;
    })
    .filter(Boolean)
    .map((s) => String(s).toUpperCase());

  let fitScore = 90;
  if (sizes.length > 0) {
    const distinctSizes = new Set(sizes);
    if (distinctSizes.size === 1) {
      fitScore = 98;
    } else if (distinctSizes.size > 1) {
      fitScore = 85;
    }
  }

  let weatherScore = 85;
  const seasonTags = rawGarments.flatMap((g) => {
    const item = findClosetItem(g, closetItems);
    const s = item?.season ?? g?.season;
    return Array.isArray(s) ? s : (typeof s === 'string' && s ? [s] : []);
  });

  if (seasonTags.length > 0) {
    const hasWinter = seasonTags.some((s) => String(s).toLowerCase().includes('winter'));
    const hasSummer = seasonTags.some((s) => String(s).toLowerCase().includes('summer'));
    if (hasWinter && hasSummer) {
      weatherScore = 60;
    } else {
      weatherScore = 92;
    }
  }

  let eventScore = 75;
  const hasEvent = outfit.usage?.event_name || outfit.source_workflow === 'event';
  if (hasEvent) {
    eventScore = 95;
  }

  let locationScore = 80;
  const location = (outfit.usage?.location || '').toLowerCase();
  if (location) {
    if (
      location.includes('museum') ||
      location.includes('church') ||
      location.includes('temple') ||
      location.includes('mosque') ||
      location.includes('synagogue') ||
      location.includes('warship') ||
      location.includes('naval') ||
      location.includes('base')
    ) {
      const isCasualOrSporty = rawGarments.some((g) => {
        const item = findClosetItem(g, closetItems);
        const dc = (item?.dress_code || g?.dress_code || '').toLowerCase();
        return dc === 'sporty' || dc === 'beachwear';
      });
      if (isCasualOrSporty) {
        locationScore = 45;
      } else {
        locationScore = 90;
      }
    } else {
      locationScore = 88;
    }
  }

  return {
    color: colorScore,
    pattern: patternScore,
    fit: fitScore,
    weather: weatherScore,
    event: eventScore,
    location: locationScore,
  };
}

export function calculateOverallMatchingGrade(metrics) {
  if (!metrics) return 0;
  return Math.round(
    (metrics.color + metrics.pattern + metrics.fit + metrics.weather + metrics.event + metrics.location) / 6
  );
}
