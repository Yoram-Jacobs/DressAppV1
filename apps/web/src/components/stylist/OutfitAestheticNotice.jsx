import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronDown, ChevronUp, ArrowRightLeft, Sparkles, CheckCircle2, PlusCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { resolveMediaUrl } from '@/lib/itemImage';
import { labelForRole } from '@/lib/taxonomy';

const ISSUE_TITLE_KEYS = {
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

const ISSUE_MESSAGE_KEYS = {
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

const ISSUE_ACTION_KEYS = {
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

/**
 * Displays deterministic outfit aesthetic, layering-fit, and contextual warnings
 * with one-click closet replacement chips and optional wardrobe gap hints.
 */
export default function OutfitAestheticNotice({
  evaluation = null,
  compact = false,
  className = '',
  onReplaceItem = null,
  defaultExpanded = false,
  outfitItems = null,
  closetItems = null,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!evaluation) return null;
  const rawIssues = Array.isArray(evaluation.issues) ? evaluation.issues : [];
  const gapNote = evaluation.wardrobe_gap_note || null;

  const translateIssueTitle = (iss) => {
    if (!iss) return '';
    const titleKey = ISSUE_TITLE_KEYS[iss.code];
    return titleKey ? t(titleKey, { defaultValue: iss.title }) : iss.title;
  };

  const translateIssueMessage = (iss) => {
    if (!iss) return '';
    if (iss.code === 'tight_over_loose_layering') {
      return t('aesthetics.tightOverLooseSummary', {
        defaultValue:
          'This outfit does not look balanced: wearing a tight outer layer over a loose inner garment causes bunching. Replace the loose garment with a tighter one that will not interfere with the garment above it.',
      });
    }
    const msgKey = ISSUE_MESSAGE_KEYS[iss.code];
    return msgKey ? t(msgKey, { defaultValue: iss.message }) : iss.message;
  };

  const translateIssueAction = (iss) => {
    if (!iss) return '';
    const actionKey = ISSUE_ACTION_KEYS[iss.code];
    return actionKey ? t(actionKey, { defaultValue: iss.action }) : iss.action;
  };

  const mergeReplacements = (lists) => {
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
  };

  const dedupedMap = new Map();
  for (const iss of rawIssues) {
    if (!iss) continue;
    const translatedTitle = translateIssueTitle(iss);
    const translatedMessage = translateIssueMessage(iss);
    const translatedAction = translateIssueAction(iss);
    const dedupeKey = `${iss.code || ''}::${translatedTitle}::${translatedMessage}::${translatedAction}`;
    if (!dedupedMap.has(dedupeKey)) {
      dedupedMap.set(dedupeKey, {
        ...iss,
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
      if (iss.severity === 'critical') {
        existing.severity = 'critical';
      }
      if (!existing.suggested_replacement_criteria && iss.suggested_replacement_criteria) {
        existing.suggested_replacement_criteria = iss.suggested_replacement_criteria;
      }
    }
  }
  const issues = Array.from(dedupedMap.values());

  if (issues.length === 0 && !gapNote) return null;

  const hasLayeringConflict = issues.some((i) => i.code === 'tight_over_loose_layering');
  const hasCritical = issues.some((i) => i.severity === 'critical');
  const replacementsMap = evaluation.suggested_replacements || {};

  const getIssueReplacements = (iss) => {
    if (!iss) return [];
    const perIssue = Array.isArray(iss.suggested_replacements) ? iss.suggested_replacements : [];
    const mapList = Array.isArray(replacementsMap[iss.code]) ? replacementsMap[iss.code] : [];
    const isBaseLayerIssue = iss.code === 'missing_base_layer' || iss.code === 'wool_without_base_layer';
    const filteredMap =
      !isBaseLayerIssue && Array.isArray(iss.affected_roles) && iss.affected_roles.length > 0
        ? mapList.filter((rep) => !rep?.role || iss.affected_roles.includes(rep.role))
        : mapList;
    return mergeReplacements([perIssue, filteredMap.length > 0 ? filteredMap : mapList]);
  };
  const firstIssueReps = issues[0] ? getIssueReplacements(issues[0]) : [];

  const itemLookup = (() => {
    const byId = new Map();
    const register = (item) => {
      if (!item || typeof item !== 'object') return;
      const ids = [item.id, item._id, item.closet_item_id]
        .filter((v) => v != null && String(v).trim() !== '')
        .map(String);
      ids.forEach((id) => {
        if (!byId.has(id)) byId.set(id, item);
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
    return byId;
  })();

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
  const localizedGapNote = (() => {
    if (!gapNote) return null;
    if (
      firstRawIssue &&
      gapNote === `Limited closet match (${firstRawIssue.title}): ${firstRawIssue.action}`
    ) {
      return t('aesthetics.wardrobeGapAuto', {
        title: translateIssueTitle(firstRawIssue),
        action: translateIssueAction(firstRawIssue),
        defaultValue: 'Limited closet match ({{title}}): {{action}}',
      });
    }
    return gapNote;
  })();

  if (compact && !expanded) {
    return (
      <div
        role="button"
        tabIndex={0}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setExpanded(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            setExpanded(true);
          }
        }}
        className={cn(
          'inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-md border cursor-pointer',
          hasCritical
            ? 'bg-rose-600 text-white border-rose-700'
            : 'bg-amber-50 dark:bg-amber-950 text-amber-950 dark:text-amber-100 border-amber-300 dark:border-amber-700',
          className
        )}
        data-testid="outfit-aesthetic-badge"
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
        <span>
          {t('aesthetics.needsAttention', { defaultValue: 'Needs Attention' })}
          {issues.length > 0 ? ` (${issues.length})` : ''}
        </span>
        {hasLayeringConflict && (
          <span className="hidden sm:inline opacity-85 font-normal">
            · {t('aesthetics.compactLayeringHint', { defaultValue: 'Replace loose inner layer' })}
          </span>
        )}
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
          }}
          className="ms-1 underline underline-offset-2 text-[10px] hover:opacity-80 cursor-pointer"
        >
          {t('common.details', { defaultValue: 'Details' })}
        </button>
      </div>
    );
  }

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={cn(
        'w-full rounded-xl border p-3 text-start shadow-lg transition-all',
        hasCritical
          ? 'bg-rose-50 dark:bg-rose-950 border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-100'
          : 'bg-amber-50 dark:bg-amber-950 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100',
        className
      )}
      data-testid="outfit-aesthetic-notice"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <AlertTriangle
            className={cn(
              'w-4 h-4 mt-0.5 shrink-0',
              hasCritical ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
            )}
          />
          <div className="min-w-0">
            <div className="text-xs font-bold tracking-tight flex flex-wrap items-center gap-1.5">
              <span>{t('aesthetics.needsAttentionHeading', { defaultValue: 'Outfit Needs Attention' })}</span>
              {issues.length > 0 && (
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-200/80 dark:bg-amber-800/70">
                  {t('aesthetics.harmonyScoreBadge', {
                    score: evaluation.harmony_score ?? 0,
                    defaultValue: 'Score {{score}}/100',
                  })}
                </span>
              )}
            </div>
            {issues[0] && (
              <p className="text-[11px] opacity-90 mt-0.5 leading-snug [unicode-bidi:plaintext]">
                {translateIssueMessage(issues[0])}
              </p>
            )}
          </div>
        </div>

        {(compact || issues.length >= 1) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label={t('common.toggleDetails', { defaultValue: 'Toggle details' })}
          >
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Issue list (expandable details + quick replacement chips) */}
      {(expanded || (!compact && issues.length === 1 && defaultExpanded) || firstIssueReps.length > 0) && (
        <div className="mt-2.5 space-y-2 border-t border-amber-200/70 dark:border-amber-800/50 pt-2">
          {(expanded ? issues : issues.slice(0, 1)).map((iss, idx) => {
            const translatedTitle = translateIssueTitle(iss);
            const translatedMessage = translateIssueMessage(iss);
            const translatedAction = translateIssueAction(iss);
            const affectedItems = resolveAffectedItems(iss);
            const reps = getIssueReplacements(iss);
            const targetRole = iss.suggested_replacement_criteria?.role || iss.affected_roles?.[0];
            const isAddAction =
              iss.code === 'missing_base_layer' ||
              iss.code === 'wool_without_base_layer' ||
              reps.some((r) => r?.action_type === 'add');

            return (
              <div key={`${iss.code}-${idx}`} className="text-[11px] space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0" />
                  <span className="[unicode-bidi:plaintext]">{translatedTitle}</span>
                </div>
                {affectedItems.length > 0 && (
                  <div className="ps-3 flex flex-wrap items-center gap-1">
                    <span className="text-[10px] opacity-75">
                      {t('aesthetics.affectedItems', { defaultValue: 'Caused by:' })}
                    </span>
                    {affectedItems.map((aff) => (
                      <span
                        key={aff.key}
                        className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-white/80 dark:bg-slate-800/80 border border-amber-300/80 dark:border-amber-700/80 [unicode-bidi:plaintext]"
                        data-testid="affected-item-pill"
                      >
                        {aff.label}
                      </span>
                    ))}
                  </div>
                )}
                {iss.code !== 'tight_over_loose_layering' &&
                  translatedMessage &&
                  idx > 0 &&
                  translatedMessage !== translateIssueMessage(issues[0]) && (
                    <p className="opacity-80 ps-3 leading-snug [unicode-bidi:plaintext]">{translatedMessage}</p>
                )}
                {translatedAction && (
                  <p className="ps-3 font-medium text-amber-900 dark:text-amber-200 leading-snug [unicode-bidi:plaintext]">
                    {translatedAction}
                  </p>
                )}
                {reps.length > 0 && (
                  <div className="ps-3 pt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] opacity-75 inline-flex items-center gap-1">
                      <ArrowRightLeft className="w-3 h-3" />
                      {isAddAction
                        ? t('aesthetics.quickAdd', { defaultValue: 'Add from closet:' })
                        : t('aesthetics.quickSwap', { defaultValue: 'Try instead:' })}
                    </span>
                    {reps.map((rep) => {
                      const repId = rep.id || rep.closet_item_id;
                      const repRole = rep.role || targetRole;
                      const thumbUrl = rep.image_url ? resolveMediaUrl(rep.image_url) : null;
                      const isRepAdd = rep.action_type === 'add' || isAddAction;
                      const chipInner = (
                        <>
                          {thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt=""
                              className="w-4 h-4 rounded-sm object-cover shrink-0 bg-stone-100"
                            />
                          ) : isRepAdd ? (
                            <PlusCircle className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          <span className="truncate max-w-[140px]">{rep.name}</span>
                          {rep.fit && (
                            <span className="text-[9px] px-1 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 uppercase">
                              {t(`aesthetics.fitLevels.${String(rep.fit).toLowerCase()}`, { defaultValue: rep.fit })}
                            </span>
                          )}
                        </>
                      );
                      if (onReplaceItem && repRole) {
                        return (
                          <button
                            key={repId || rep.name}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onReplaceItem(repRole, rep.rawItem || rep, iss);
                            }}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer shadow-xs"
                            data-testid={`swap-suggestion-${repId}`}
                          >
                            {chipInner}
                          </button>
                        );
                      }
                      return (
                        <span
                          key={repId || rep.name}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/85 dark:bg-slate-800/85 border border-amber-300/80 dark:border-amber-700/80 shadow-xs"
                          data-testid={`swap-suggestion-${repId}`}
                        >
                          {chipInner}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {localizedGapNote && (
        <div
          className="mt-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/50 flex items-start gap-1.5 text-[11px] opacity-90"
          data-testid="wardrobe-gap-note"
        >
          <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="[unicode-bidi:plaintext]">{localizedGapNote}</span>
        </div>
      )}
    </div>
  );
}
