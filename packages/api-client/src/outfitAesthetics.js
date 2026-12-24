/**
 * packages/api-client/src/outfitAesthetics.js
 *
 * Pure, framework-free Outfit Aesthetics client & notice presenter shared by Web and Mobile (ADR-0015).
 * Centralizes payload normalization (all metadata fields), LRU caching + in-flight deduplication,
 * issue deduplication/translation, culprit pill resolution, and replacement chip merging.
 */

const VALID_ROLES = new Set([
  'top',
  'bottom',
  'dress',
  'outerwear',
  'shoes',
  'footwear',
  'belt',
  'headwear',
  'glasses',
  'bag',
  'accessory',
]);

export const AESTHETIC_ISSUE_TITLE_KEYS = {
  tight_over_loose_layering: 'aesthetics.issues.tightOverLooseTitle',
  fabric_weight_clash: 'aesthetics.issues.fabricWeightTitle',
  hemline_discipline_clash: 'aesthetics.issues.hemlineDisciplineTitle',
  color_clash: 'aesthetics.issues.colorClashTitle',
  color_undertone_clash: 'aesthetics.issues.colorUndertoneTitle',
  suit_shoe_color_clash: 'aesthetics.issues.suitShoeClashTitle',
  near_miss_separates: 'aesthetics.issues.nearMissSeparatesTitle',
  pattern_clash: 'aesthetics.issues.patternClashTitle',
  double_volume_clash: 'aesthetics.issues.doubleVolumeTitle',
  body_cut_mismatch: 'aesthetics.issues.bodyCutTitle',
  footwear_formality_clash: 'aesthetics.issues.footwearClashTitle',
  accessory_formality_clash: 'aesthetics.issues.accessoryClashTitle',
  missing_base_layer: 'aesthetics.issues.missingBaseLayerTitle',
  wool_without_base_layer: 'aesthetics.issues.woolWithoutBaseLayerTitle',
  weather_thermal_mismatch: 'aesthetics.issues.weatherMismatchTitle',
  location_safety_violation: 'aesthetics.issues.locationSafetyTitle',
  event_dresscode_mismatch: 'aesthetics.issues.eventDresscodeTitle',
  modesty_violation: 'aesthetics.issues.modestyTitle',
};

export const AESTHETIC_ISSUE_MESSAGE_KEYS = {
  tight_over_loose_layering: 'aesthetics.tightOverLooseSummary',
  fabric_weight_clash: 'aesthetics.issues.fabricWeightMessage',
  hemline_discipline_clash: 'aesthetics.issues.hemlineDisciplineMessage',
  color_clash: 'aesthetics.issues.colorClashMessage',
  color_undertone_clash: 'aesthetics.issues.colorUndertoneMessage',
  suit_shoe_color_clash: 'aesthetics.issues.suitShoeClashMessage',
  near_miss_separates: 'aesthetics.issues.nearMissSeparatesMessage',
  pattern_clash: 'aesthetics.issues.patternClashMessage',
  double_volume_clash: 'aesthetics.issues.doubleVolumeMessage',
  body_cut_mismatch: 'aesthetics.issues.bodyCutMessage',
  footwear_formality_clash: 'aesthetics.issues.footwearClashMessage',
  accessory_formality_clash: 'aesthetics.issues.accessoryClashMessage',
  missing_base_layer: 'aesthetics.issues.missingBaseLayerMessage',
  wool_without_base_layer: 'aesthetics.issues.woolWithoutBaseLayerMessage',
  weather_thermal_mismatch: 'aesthetics.issues.weatherMismatchMessage',
  location_safety_violation: 'aesthetics.issues.locationSafetyMessage',
  event_dresscode_mismatch: 'aesthetics.issues.eventDresscodeMessage',
  modesty_violation: 'aesthetics.issues.modestyMessage',
};

export const AESTHETIC_ISSUE_ACTION_KEYS = {
  tight_over_loose_layering: 'aesthetics.issues.tightOverLooseAction',
  fabric_weight_clash: 'aesthetics.issues.fabricWeightAction',
  hemline_discipline_clash: 'aesthetics.issues.hemlineDisciplineAction',
  color_clash: 'aesthetics.issues.colorClashAction',
  color_undertone_clash: 'aesthetics.issues.colorUndertoneAction',
  suit_shoe_color_clash: 'aesthetics.issues.suitShoeClashAction',
  near_miss_separates: 'aesthetics.issues.nearMissSeparatesAction',
  pattern_clash: 'aesthetics.issues.patternClashAction',
  double_volume_clash: 'aesthetics.issues.doubleVolumeAction',
  body_cut_mismatch: 'aesthetics.issues.bodyCutAction',
  footwear_formality_clash: 'aesthetics.issues.footwearClashAction',
  accessory_formality_clash: 'aesthetics.issues.accessoryClashAction',
  missing_base_layer: 'aesthetics.issues.missingBaseLayerAction',
  wool_without_base_layer: 'aesthetics.issues.woolWithoutBaseLayerAction',
  weather_thermal_mismatch: 'aesthetics.issues.weatherMismatchAction',
  location_safety_violation: 'aesthetics.issues.locationSafetyAction',
  event_dresscode_mismatch: 'aesthetics.issues.eventDresscodeAction',
  modesty_violation: 'aesthetics.issues.modestyAction',
};

function normalizeWeather(weather) {
  if (!weather) return null;
  if (typeof weather === 'string') {
    const trimmed = weather.trim();
    return trimmed ? { summary: trimmed } : null;
  }
  if (typeof weather === 'object') return weather;
  return null;
}

function resolveClosetLookup(closetItems) {
  const byId = new Map();
  if (!Array.isArray(closetItems)) return byId;
  closetItems.forEach((it) => {
    if (!it || typeof it !== 'object') return;
    const id = it.id || it._id;
    if (id) byId.set(String(id), it);
  });
  return byId;
}

function normalizeRole(rawRole) {
  const low = String(rawRole || '').trim().toLowerCase();
  if (!low) return undefined;
  const clean = low.replace(/_\d+$/, '');
  if (clean === 'footwear') return 'shoes';
  if (
    clean === 'mid_layer' ||
    clean === 'midlayer' ||
    clean === 'mid' ||
    clean === 'outer_layer' ||
    clean === 'outer_layer_shell' ||
    clean === 'outer_shell' ||
    clean === 'outerwear_shell' ||
    clean === 'shell' ||
    clean === 'shell_layer'
  ) {
    return 'outerwear';
  }
  if (VALID_ROLES.has(clean)) return clean;
  return clean;
}

/**
 * Normalize an array or slot-map of garment items into `EvaluateOutfitItemIn` objects,
 * enriching missing garment metadata from `closetItems`.
 * @param {any} items
 * @param {any[]} [closetItems]
 * @returns {any[]}
 */
export function normalizeEvaluationPayloadItems(items, closetItems = []) {
  if (!items) return [];
  const rawEntries = Array.isArray(items)
    ? items.map((it) => ({ item: it, slotRole: null }))
    : typeof items === 'object'
      ? Object.entries(items).map(([slotKey, it]) => ({ item: it, slotRole: slotKey }))
      : [];

  if (rawEntries.length === 0) return [];
  const byId = resolveClosetLookup(closetItems);

  const normalized = [];
  for (const { item, slotRole } of rawEntries) {
    if (!item || typeof item !== 'object') continue;
    const cid = item.closet_item_id || item.id || item._id || null;
    const closetMatch = cid ? byId.get(String(cid)) : null;
    const merged = closetMatch ? { ...closetMatch, ...item } : item;

    const hasIdentity = Boolean(
      merged.id ||
        merged.closet_item_id ||
        merged.title ||
        merged.name ||
        merged.category ||
        merged.sub_category ||
        merged.url
    );
    if (!hasIdentity) continue;

    const payloadItem = {};
    const resolvedId = merged.id || merged._id || merged.closet_item_id;
    const resolvedClosetId = merged.closet_item_id || merged.id || merged._id;
    if (resolvedId != null) payloadItem.id = String(resolvedId);
    if (resolvedClosetId != null) payloadItem.closet_item_id = String(resolvedClosetId);

    const role = normalizeRole(merged.role || merged.slot || slotRole);
    if (role) payloadItem.role = role;
    if (merged.category) payloadItem.category = String(merged.category);
    if (merged.sub_category) payloadItem.sub_category = String(merged.sub_category);
    if (merged.item_type) payloadItem.item_type = String(merged.item_type);
    if (merged.formality) payloadItem.formality = String(merged.formality);
    if (merged.title) payloadItem.title = String(merged.title);
    if (merged.name) payloadItem.name = String(merged.name);
    if (merged.color) payloadItem.color = String(merged.color);
    if (Array.isArray(merged.colors)) payloadItem.colors = merged.colors;
    if (merged.pattern) payloadItem.pattern = String(merged.pattern);
    if (merged.material) payloadItem.material = String(merged.material);
    if (merged.fit || merged.avatar_fit?.fit_level) {
      payloadItem.fit = String(merged.fit || merged.avatar_fit.fit_level);
    }
    if (merged.cut) payloadItem.cut = String(merged.cut);
    if (merged.silhouette) payloadItem.silhouette = String(merged.silhouette);
    if (merged.sleeve_length) payloadItem.sleeve_length = String(merged.sleeve_length);
    if (merged.dress_code) payloadItem.dress_code = String(merged.dress_code);
    if (Array.isArray(merged.tags)) payloadItem.tags = merged.tags.map(String);

    normalized.push(payloadItem);
  }
  return normalized;
}

export function extractTightOverLooseConflict(evaluation) {
  if (!evaluation || typeof evaluation !== 'object') return null;
  if (evaluation.tightOverLooseConflict && typeof evaluation.tightOverLooseConflict === 'object') {
    return evaluation.tightOverLooseConflict;
  }
  const visuals = Array.isArray(evaluation.visual_conflicts) ? evaluation.visual_conflicts : [];
  const bunching = visuals.find((v) => v && v.type === 'layering_bunching');
  if (bunching) return bunching;

  const issues = Array.isArray(evaluation.issues) ? evaluation.issues : [];
  const issue = issues.find((iss) => iss && iss.code === 'tight_over_loose_layering' && iss.visual_effect);
  return issue?.visual_effect || null;
}

export function enrichOutfitEvaluation(evaluation) {
  if (!evaluation || typeof evaluation !== 'object') return null;
  const conflict = extractTightOverLooseConflict(evaluation);
  if (evaluation.tightOverLooseConflict === conflict) return evaluation;
  return {
    ...evaluation,
    tightOverLooseConflict: conflict,
  };
}

export function buildEvaluationItemSignature(normalizedItems = []) {
  return normalizedItems
    .map((it) => `${it.role || ''}:${it.closet_item_id || it.id || it.title || it.name || ''}`)
    .join('|');
}

export function buildEvaluationCacheKey(items, opts = {}) {
  const normalizedItems =
    Array.isArray(items) && opts._preNormalized
      ? items
      : normalizeEvaluationPayloadItems(items, opts.closetItems);
  const weather = normalizeWeather(opts.weather);
  const weatherKey = weather
    ? `${weather.temp_c ?? ''}:${weather.feels_like_c ?? ''}:${weather.condition ?? ''}:${weather.summary ?? ''}`
    : '';
  const itemKey = normalizedItems
    .map((it) =>
      [
        it.closet_item_id || it.id || '',
        it.role || '',
        it.category || '',
        it.sub_category || '',
        it.title || it.name || '',
        it.color || '',
        it.fit || '',
        it.cut || '',
        it.pattern || '',
        it.material || '',
        it.sleeve_length || '',
        it.dress_code || '',
      ].join(':')
    )
    .join(';');

  return JSON.stringify({
    items: itemKey,
    weather: weatherKey,
    occasion: opts.occasion || 'daily',
    location: opts.location || '',
    eventName: opts.eventName || '',
    targetDate: opts.targetDate || '',
    includeReplacements: opts.includeReplacements !== false,
  });
}

export function hasReplacementSuggestions(ev) {
  if (!ev || typeof ev !== 'object') return false;
  if (ev.suggested_replacements && typeof ev.suggested_replacements === 'object') {
    if (Object.values(ev.suggested_replacements).some((arr) => Array.isArray(arr) && arr.length > 0)) {
      return true;
    }
  }
  if (Array.isArray(ev.issues)) {
    return ev.issues.some((iss) => Array.isArray(iss?.suggested_replacements) && iss.suggested_replacements.length > 0);
  }
  return false;
}

/**
 * Create a bounded LRU-cached, in-flight-deduplicated outfit evaluation client.
 * @param {{ evaluateFn?: (payload: any) => Promise<any>, maxEntries?: number }} [opts]
 */
export function createOutfitEvaluationClient({ evaluateFn, maxEntries = 48 } = {}) {
  const cache = new Map();
  const inflight = new Map();

  const writeCache = (key, value) => {
    if (cache.has(key)) {
      cache.delete(key);
    } else if (cache.size >= maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(key, value);
  };

  return {
    getCached(key) {
      return cache.get(key) || null;
    },
    clear() {
      cache.clear();
      inflight.clear();
    },
    size() {
      return cache.size;
    },
    async evaluate(items, opts = {}) {
      const normalizedItems = normalizeEvaluationPayloadItems(items, opts.closetItems);
      if (normalizedItems.length === 0) return null;

      const cacheKey = buildEvaluationCacheKey(normalizedItems, { ...opts, _preNormalized: true });
      if (cache.has(cacheKey)) {
        const hit = cache.get(cacheKey);
        cache.delete(cacheKey);
        cache.set(cacheKey, hit);
        return hit;
      }

      if (inflight.has(cacheKey)) {
        return inflight.get(cacheKey);
      }

      const fn = typeof opts.evaluateFn === 'function' ? opts.evaluateFn : evaluateFn;
      if (typeof fn !== 'function') return null;

      const payload = {
        items: normalizedItems,
        weather: normalizeWeather(opts.weather),
        location: opts.location || null,
        occasion: opts.occasion || 'daily',
        event_name: opts.eventName || null,
        target_date: opts.targetDate || null,
        include_replacements: opts.includeReplacements !== false,
      };

      const promise = Promise.resolve()
        .then(() => fn(payload))
        .then((res) => {
          if (!res || typeof res !== 'object') return null;
          const enriched = enrichOutfitEvaluation(res);
          writeCache(cacheKey, enriched);
          return enriched;
        })
        .catch(() => null)
        .finally(() => {
          inflight.delete(cacheKey);
        });

      inflight.set(cacheKey, promise);
      return promise;
    },
  };
}

function mergeReplacements(lists) {
  const out = [];
  const seen = new Set();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const rep of list) {
      if (!rep) continue;
      const rid = String(rep.id || rep.closet_item_id || rep.name || '');
      if (!rid || seen.has(rid)) continue;
      seen.add(rid);
      out.push(rep);
    }
  }
  return out;
}

/**
 * Pure, framework-free presenter turning a backend evaluation payload into a localized view model
 * for both Web `OutfitAestheticNotice.jsx` and Mobile `OutfitAestheticNotice.tsx`.
 * @param {any} evaluation
 * @param {{ t?: (key: string, opts?: any) => string, labelForRole?: (role: string, t?: any) => string, outfitItems?: any, closetItems?: any[] }} [opts]
 */
export function presentOutfitAestheticNotice(evaluation, opts = {}) {
  if (!evaluation || typeof evaluation !== 'object') return null;
  const {
    t = (_k, o) => o?.defaultValue || _k,
    labelForRole = (r) => r,
    outfitItems = null,
    closetItems = null,
  } = opts;

  const rawIssues = Array.isArray(evaluation.issues) ? evaluation.issues : [];
  const gapNote = evaluation.wardrobe_gap_note || null;

  const translateTitle = (iss) => {
    if (!iss) return '';
    const key = AESTHETIC_ISSUE_TITLE_KEYS[iss.code];
    return key ? t(key, { defaultValue: iss.title }) : iss.title;
  };
  const translateMessage = (iss) => {
    if (!iss) return '';
    if (iss.code === 'tight_over_loose_layering') {
      return t('aesthetics.tightOverLooseSummary', {
        defaultValue:
          'This outfit does not look balanced: wearing a tight outer layer over a loose inner garment causes bunching. Replace the loose garment with a tighter one that will not interfere with the garment above it.',
      });
    }
    const key = AESTHETIC_ISSUE_MESSAGE_KEYS[iss.code];
    return key ? t(key, { defaultValue: iss.message }) : iss.message;
  };
  const translateAction = (iss) => {
    if (!iss) return '';
    const key = AESTHETIC_ISSUE_ACTION_KEYS[iss.code];
    return key ? t(key, { defaultValue: iss.action }) : iss.action;
  };

  const dedupedMap = new Map();
  for (const iss of rawIssues) {
    if (!iss) continue;
    const translatedTitle = translateTitle(iss);
    const translatedMessage = translateMessage(iss);
    const translatedAction = translateAction(iss);
    const dedupeKey = `${iss.code || ''}::${translatedTitle}::${translatedMessage}::${translatedAction}`;
    if (!dedupedMap.has(dedupeKey)) {
      dedupedMap.set(dedupeKey, {
        ...iss,
        translatedTitle,
        translatedMessage,
        translatedAction,
        affected_roles: Array.isArray(iss.affected_roles)
          ? Array.from(new Set(iss.affected_roles))
          : [],
        affected_item_ids: Array.isArray(iss.affected_item_ids)
          ? Array.from(new Set(iss.affected_item_ids.map(String)))
          : [],
        suggested_replacements: mergeReplacements([iss.suggested_replacements]),
      });
    } else {
      const existing = dedupedMap.get(dedupeKey);
      if (Array.isArray(iss.affected_roles) && iss.affected_roles.length > 0) {
        existing.affected_roles = Array.from(
          new Set([...(existing.affected_roles || []), ...iss.affected_roles])
        );
      }
      if (Array.isArray(iss.affected_item_ids) && iss.affected_item_ids.length > 0) {
        existing.affected_item_ids = Array.from(
          new Set([...(existing.affected_item_ids || []), ...iss.affected_item_ids.map(String)])
        );
      }
      if (Array.isArray(iss.suggested_replacements) && iss.suggested_replacements.length > 0) {
        existing.suggested_replacements = mergeReplacements([
          existing.suggested_replacements,
          iss.suggested_replacements,
        ]);
      }
      if (iss.severity === 'critical') existing.severity = 'critical';
      if (!existing.suggested_replacement_criteria && iss.suggested_replacement_criteria) {
        existing.suggested_replacement_criteria = iss.suggested_replacement_criteria;
      }
    }
  }

  const issues = Array.from(dedupedMap.values());
  if (issues.length === 0 && !gapNote) return null;

  const replacementsMap = evaluation.suggested_replacements || {};
  const getIssueReplacements = (iss) => {
    if (!iss) return [];
    const perIssue = Array.isArray(iss.suggested_replacements) ? iss.suggested_replacements : [];
    const mapList = Array.isArray(replacementsMap[iss.code]) ? replacementsMap[iss.code] : [];
    const isBaseLayerIssue =
      iss.code === 'missing_base_layer' || iss.code === 'wool_without_base_layer';
    const filteredMap =
      !isBaseLayerIssue && Array.isArray(iss.affected_roles) && iss.affected_roles.length > 0
        ? mapList.filter((rep) => !rep?.role || iss.affected_roles.includes(rep.role))
        : mapList;
    return mergeReplacements([perIssue, filteredMap.length > 0 ? filteredMap : mapList]);
  };

  const itemLookup = new Map();
  const register = (item) => {
    if (!item || typeof item !== 'object') return;
    [item.id, item._id, item.closet_item_id]
      .filter((v) => v != null && String(v).trim() !== '')
      .map(String)
      .forEach((id) => {
        if (!itemLookup.has(id)) itemLookup.set(id, item);
      });
  };
  if (Array.isArray(outfitItems)) {
    outfitItems.forEach(register);
  } else if (outfitItems && typeof outfitItems === 'object') {
    Object.values(outfitItems).forEach(register);
  }
  if (Array.isArray(closetItems)) {
    closetItems.forEach(register);
  }

  const resolveAffectedItems = (iss) => {
    if (!iss) return [];
    const out = [];
    const seen = new Set();
    const ids = Array.isArray(iss.affected_item_ids) ? iss.affected_item_ids : [];
    ids.forEach((rawId) => {
      const id = String(rawId || '').trim();
      if (!id) return;
      const matched = itemLookup.get(id);
      if (!matched) return;
      const label = String(matched.title || matched.name || matched.description || '').trim();
      if (!label) return;
      const key = `${id}:${label.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ key, label });
    });
    if (out.length === 0 && Array.isArray(iss.affected_roles)) {
      iss.affected_roles.forEach((role) => {
        const cleanRole = String(role || '').trim();
        if (!cleanRole) return;
        const label = labelForRole(cleanRole, t);
        const key = `role:${cleanRole.toLowerCase()}`;
        if (seen.has(key) || !label) return;
        seen.add(key);
        out.push({ key, label });
      });
    }
    return out;
  };

  const firstRawIssue = rawIssues[0] || issues[0];
  let localizedGapNote = gapNote;
  if (
    gapNote &&
    firstRawIssue &&
    gapNote === `Limited closet match (${firstRawIssue.title}): ${firstRawIssue.action}`
  ) {
    localizedGapNote = t('aesthetics.wardrobeGapAuto', {
      title: translateTitle(firstRawIssue),
      action: translateAction(firstRawIssue),
      defaultValue: 'Limited closet match ({{title}}): {{action}}',
    });
  }

  const enrichedIssues = issues.map((iss) => ({
    ...iss,
    affectedItems: resolveAffectedItems(iss),
    resolvedReplacements: getIssueReplacements(iss),
  }));

  return {
    issues: enrichedIssues,
    hasLayeringConflict: enrichedIssues.some((i) => i.code === 'tight_over_loose_layering'),
    hasCritical: enrichedIssues.some((i) => i.severity === 'critical'),
    localizedGapNote,
    firstIssueReplacements: enrichedIssues[0]?.resolvedReplacements || [],
    translateIssueTitle: translateTitle,
    translateIssueMessage: translateMessage,
    translateIssueAction: translateAction,
    getIssueReplacements,
    resolveAffectedItems,
  };
}
