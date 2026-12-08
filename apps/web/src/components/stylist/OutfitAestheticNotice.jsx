import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ChevronDown, ChevronUp, ArrowRightLeft, Sparkles, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';

const ISSUE_TITLE_KEYS = {
  tight_over_loose_layering: 'aesthetics.issues.tightOverLooseTitle',
  color_clash: 'aesthetics.issues.colorClashTitle',
  suit_shoe_color_clash: 'aesthetics.issues.suitShoeClashTitle',
  pattern_clash: 'aesthetics.issues.patternClashTitle',
  double_volume_clash: 'aesthetics.issues.doubleVolumeTitle',
  body_cut_mismatch: 'aesthetics.issues.bodyCutTitle',
  footwear_formality_clash: 'aesthetics.issues.footwearClashTitle',
  weather_thermal_mismatch: 'aesthetics.issues.weatherMismatchTitle',
  location_safety_violation: 'aesthetics.issues.locationSafetyTitle',
  event_dresscode_mismatch: 'aesthetics.issues.eventDresscodeTitle',
  modesty_violation: 'aesthetics.issues.modestyTitle',
};

const ISSUE_ACTION_KEYS = {
  tight_over_loose_layering: 'aesthetics.issues.tightOverLooseAction',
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
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!evaluation) return null;
  const issues = Array.isArray(evaluation.issues) ? evaluation.issues : [];
  const gapNote = evaluation.wardrobe_gap_note || null;

  if (issues.length === 0 && !gapNote) return null;

  const hasLayeringConflict = issues.some((i) => i.code === 'tight_over_loose_layering');
  const hasCritical = issues.some((i) => i.severity === 'critical');
  const replacementsMap = evaluation.suggested_replacements || {};

  if (compact && !expanded) {
    return (
      <div
        className={cn(
          'inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold shadow-sm border backdrop-blur-sm',
          hasCritical
            ? 'bg-rose-500/90 text-white border-rose-600/80'
            : 'bg-amber-50/95 dark:bg-amber-950/90 text-amber-900 dark:text-amber-100 border-amber-300/80 dark:border-amber-700/70',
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
      className={cn(
        'w-full rounded-xl border p-3 text-start shadow-sm transition-all',
        hasCritical
          ? 'bg-rose-50/95 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800/70 text-rose-950 dark:text-rose-100'
          : 'bg-amber-50/95 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800/70 text-amber-950 dark:text-amber-100',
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
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-200/70 dark:bg-amber-800/60">
                  {t('aesthetics.harmonyScoreBadge', {
                    score: evaluation.harmony_score ?? 0,
                    defaultValue: 'Score {{score}}/100',
                  })}
                </span>
              )}
            </div>
            {issues[0] && (
              <p className="text-[11px] opacity-90 mt-0.5 leading-snug">
                {issues[0].code === 'tight_over_loose_layering'
                  ? t('aesthetics.tightOverLooseSummary', {
                      defaultValue:
                        'This outfit does not look balanced: wearing a tight outer layer over a loose inner garment causes bunching. Replace the loose garment with a tighter one that will not interfere with the garment above it.',
                    })
                  : issues[0].message}
              </p>
            )}
          </div>
        </div>

        {(compact || issues.length > 1) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label={t('common.toggleDetails', { defaultValue: 'Toggle details' })}
          >
            {compact && expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : expanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      {/* Issue list (always show primary actionable suggestion + expandable extras) */}
      {(expanded || issues.length === 1 || Boolean(replacementsMap[issues[0]?.code]?.length)) && (
        <div className="mt-2.5 space-y-2 border-t border-amber-200/70 dark:border-amber-800/50 pt-2">
          {(expanded ? issues : issues.slice(0, 1)).map((iss, idx) => {
            const titleKey = ISSUE_TITLE_KEYS[iss.code];
            const actionKey = ISSUE_ACTION_KEYS[iss.code];
            const translatedTitle = titleKey
              ? t(titleKey, { defaultValue: iss.title })
              : iss.title;
            const translatedAction = actionKey
              ? t(actionKey, { defaultValue: iss.action })
              : iss.action;
            const reps = replacementsMap[iss.code] || [];
            const targetRole = iss.suggested_replacement_criteria?.role || iss.affected_roles?.[0];

            return (
              <div key={`${iss.code}-${idx}`} className="text-[11px] space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0" />
                  <span>{translatedTitle}</span>
                </div>
                {iss.code !== 'tight_over_loose_layering' && iss.message && idx > 0 && (
                  <p className="opacity-80 ps-3 leading-snug">{iss.message}</p>
                )}
                {translatedAction && (
                  <p className="ps-3 font-medium text-amber-900 dark:text-amber-200 leading-snug">
                    {translatedAction}
                  </p>
                )}
                {reps.length > 0 && onReplaceItem && targetRole && (
                  <div className="ps-3 pt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] opacity-75 inline-flex items-center gap-1">
                      <ArrowRightLeft className="w-3 h-3" />
                      {t('aesthetics.quickSwap', { defaultValue: 'Try instead:' })}
                    </span>
                    {reps.map((rep) => (
                      <button
                        key={rep.id || rep.closet_item_id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onReplaceItem(targetRole, rep.rawItem || rep, iss);
                        }}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/90 dark:bg-slate-800/90 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer shadow-xs"
                        data-testid={`swap-suggestion-${rep.id || rep.closet_item_id}`}
                      >
                        <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate max-w-[140px]">{rep.name}</span>
                        {rep.fit && (
                          <span className="text-[9px] px-1 rounded bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 uppercase">
                            {rep.fit}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {gapNote && (
        <div
          className="mt-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/50 flex items-start gap-1.5 text-[11px] opacity-90"
          data-testid="wardrobe-gap-note"
        >
          <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>{gapNote}</span>
        </div>
      )}
    </div>
  );
}
