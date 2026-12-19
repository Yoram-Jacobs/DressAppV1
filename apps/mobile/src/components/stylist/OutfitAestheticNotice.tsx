/**
 * apps/mobile/src/components/stylist/OutfitAestheticNotice.tsx
 *
 * Native port of apps/web/src/components/stylist/OutfitAestheticNotice.jsx.
 * Displays deterministic outfit aesthetic, layering-fit, and contextual warnings
 * with one-tap closet replacement chips and localized wardrobe gap notes.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  I18nManager,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { Image } from 'expo-image';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { isRtl as isRtlLang } from '@mobile/lib/i18n';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import { resolveImageUrl } from '@mobile/lib/imageUtils';
import { labelForRole } from '@mobile/lib/taxonomy';

const ISSUE_TITLE_KEYS: Record<string, string> = {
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

const ISSUE_MESSAGE_KEYS: Record<string, string> = {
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

const ISSUE_ACTION_KEYS: Record<string, string> = {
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

export interface AestheticIssue {
  code: string;
  severity?: string;
  title?: string;
  message?: string;
  action?: string;
  affected_roles?: string[];
  affected_item_ids?: string[];
  suggested_replacements?: any[];
  suggested_replacement_criteria?: { role?: string };
}

export interface AestheticEvaluation {
  harmony_score?: number;
  is_aesthetic_pass?: boolean;
  issues?: AestheticIssue[];
  suggested_replacements?: Record<string, any[]>;
  wardrobe_gap_note?: string | null;
}

export interface OutfitAestheticNoticeProps {
  evaluation?: AestheticEvaluation | null;
  compact?: boolean;
  defaultExpanded?: boolean;
  onReplaceItem?: (role: string, replacement: any, issue?: AestheticIssue) => void;
  outfitItems?: any[] | Record<string, any> | null;
  closetItems?: any[] | null;
}

export function OutfitAestheticNotice({
  evaluation = null,
  compact = false,
  defaultExpanded = false,
  onReplaceItem,
  outfitItems = null,
  closetItems = null,
}: OutfitAestheticNoticeProps) {
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());
  const [expanded, setExpanded] = useState(defaultExpanded);

  if (!evaluation) return null;
  const rawIssues = Array.isArray(evaluation.issues) ? evaluation.issues : [];
  const gapNote = evaluation.wardrobe_gap_note || null;

  const translateIssueTitle = (iss?: AestheticIssue) => {
    if (!iss) return '';
    const key = ISSUE_TITLE_KEYS[iss.code];
    return key ? t(key, { defaultValue: iss.title || iss.code }) : (iss.title || iss.code);
  };

  const translateIssueMessage = (iss?: AestheticIssue) => {
    if (!iss) return '';
    if (iss.code === 'tight_over_loose_layering') {
      return t('aesthetics.tightOverLooseSummary', {
        defaultValue:
          'This outfit does not look balanced: wearing a tight outer layer over a loose inner garment causes bunching. Replace the loose garment with a tighter one that will not interfere with the garment above it.',
      });
    }
    const key = ISSUE_MESSAGE_KEYS[iss.code];
    return key ? t(key, { defaultValue: iss.message || '' }) : (iss.message || '');
  };

  const translateIssueAction = (iss?: AestheticIssue) => {
    if (!iss) return '';
    const key = ISSUE_ACTION_KEYS[iss.code];
    return key ? t(key, { defaultValue: iss.action || '' }) : (iss.action || '');
  };

  const mergeReplacements = (lists: Array<any[] | undefined>) => {
    const out: any[] = [];
    const seen = new Set<string>();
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

  const dedupedMap = new Map<string, AestheticIssue>();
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
      const existing = dedupedMap.get(dedupeKey)!;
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

  const palette = hasCritical
    ? {
        bg: isDark ? '#450A0A' : '#FEF2F2',
        border: isDark ? '#991B1B' : '#FCA5A5',
        divider: isDark ? 'rgba(153, 27, 27, 0.5)' : 'rgba(252, 165, 165, 0.6)',
        text: isDark ? '#FEE2E2' : '#7F1D1D',
        subtext: isDark ? '#FECACA' : '#991B1B',
        badgeBg: isDark ? '#7F1D1D' : '#FECACA',
        icon: isDark ? '#F87171' : '#DC2626',
      }
    : {
        bg: isDark ? '#451A03' : '#FFFBEB',
        border: isDark ? '#B45309' : '#FCD34D',
        divider: isDark ? 'rgba(180, 83, 9, 0.5)' : 'rgba(252, 211, 77, 0.7)',
        text: isDark ? '#FEF3C7' : '#78350F',
        subtext: isDark ? '#FDE68A' : '#92400E',
        badgeBg: isDark ? '#78350F' : '#FDE68A',
        icon: isDark ? '#FBBF24' : '#B45309',
      };

  if (compact && !expanded) {
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setExpanded(true)}
        style={[
          styles.compactPill,
          {
            backgroundColor: hasCritical ? '#DC2626' : palette.bg,
            borderColor: hasCritical ? '#B91C1C' : palette.border,
            flexDirection: isRtl ? 'row-reverse' : 'row',
          },
        ]}
        testID="outfit-aesthetic-badge"
      >
        <Lucide.AlertTriangle size={13} color={hasCritical ? '#FFFFFF' : palette.icon} />
        <Text
          style={[
            styles.compactText,
            { color: hasCritical ? '#FFFFFF' : palette.text },
          ]}
          numberOfLines={2}
        >
          {t('aesthetics.needsAttention', { defaultValue: 'Needs Attention' })}
          {issues.length > 0 ? ` (${issues.length})` : ''}
          {hasLayeringConflict
            ? ` · ${t('aesthetics.compactLayeringHint', { defaultValue: 'Replace loose inner layer' })}`
            : ''}
        </Text>
        <Text
          style={[
            styles.compactDetailsLink,
            { color: hasCritical ? '#FFFFFF' : palette.subtext },
          ]}
        >
          {t('common.details', { defaultValue: 'Details' })}
        </Text>
      </TouchableOpacity>
    );
  }

  const getIssueReplacements = (iss?: AestheticIssue) => {
    if (!iss) return [];
    const perIssue = Array.isArray(iss.suggested_replacements) ? iss.suggested_replacements : [];
    const mapList = Array.isArray(replacementsMap[iss.code]) ? replacementsMap[iss.code] : [];
    const isBaseLayerIssue = iss.code === 'missing_base_layer' || iss.code === 'wool_without_base_layer';
    const filteredMap =
      !isBaseLayerIssue && Array.isArray(iss.affected_roles) && iss.affected_roles.length > 0
        ? mapList.filter((rep: any) => !rep?.role || iss.affected_roles!.includes(rep.role))
        : mapList;
    return mergeReplacements([perIssue, filteredMap.length > 0 ? filteredMap : mapList]);
  };

  const firstReps = issues[0] ? getIssueReplacements(issues[0]) : [];
  const showIssueList =
    expanded ||
    (!compact && issues.length === 1 && defaultExpanded) ||
    firstReps.length > 0;

  const itemLookup = (() => {
    const byId = new Map<string, any>();
    const register = (item: any) => {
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

  const resolveAffectedItems = (iss: AestheticIssue): Array<{ key: string; label: string }> => {
    if (!iss) return [];
    const out: Array<{ key: string; label: string }> = [];
    const seen = new Set<string>();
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

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
      ]}
      testID="outfit-aesthetic-notice"
    >
      <View style={[styles.headerRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
        <View style={[styles.headerLeft, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
          <Lucide.AlertTriangle size={16} color={palette.icon} style={{ marginTop: 2 }} />
          <View style={styles.headerTextCol}>
            <View style={[styles.headingRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <Text style={[styles.headingText, { color: palette.text }]}>
                {t('aesthetics.needsAttentionHeading', { defaultValue: 'Outfit Needs Attention' })}
              </Text>
              {issues.length > 0 && evaluation.harmony_score != null && (
                <View style={[styles.scoreBadge, { backgroundColor: palette.badgeBg }]}>
                  <Text style={[styles.scoreBadgeText, { color: palette.text }]}>
                    {t('aesthetics.harmonyScoreBadge', {
                      score: evaluation.harmony_score ?? 0,
                      defaultValue: 'Score {{score}}/100',
                    })}
                  </Text>
                </View>
              )}
            </View>
            {issues[0] && (
              <Text style={[styles.summaryText, { color: palette.text }]}>
                {translateIssueMessage(issues[0])}
              </Text>
            )}
          </View>
        </View>

        {(compact || issues.length >= 1) && (
          <TouchableOpacity
            onPress={() => setExpanded((prev) => !prev)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.toggleBtn}
            accessibilityLabel={t('common.toggleDetails', { defaultValue: 'Toggle details' })}
          >
            {expanded ? (
              <Lucide.ChevronUp size={15} color={palette.text} />
            ) : (
              <Lucide.ChevronDown size={15} color={palette.text} />
            )}
          </TouchableOpacity>
        )}
      </View>

      {showIssueList && issues.length > 0 && (
        <View style={[styles.issuesList, { borderTopColor: palette.divider }]}>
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
              reps.some((r: any) => r?.action_type === 'add');

            return (
              <View key={`${iss.code}-${idx}`} style={styles.issueItem}>
                <View style={[styles.issueTitleRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <View style={[styles.bulletDot, { backgroundColor: palette.icon }]} />
                  <Text style={[styles.issueTitleText, { color: palette.text }]}>
                    {translatedTitle}
                  </Text>
                </View>

                {affectedItems.length > 0 && (
                  <View style={[styles.affectedRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <Text style={[styles.affectedLabel, { color: palette.subtext }]}>
                      {t('aesthetics.affectedItems', { defaultValue: 'Caused by:' })}
                    </Text>
                    {affectedItems.map((aff) => (
                      <View
                        key={aff.key}
                        style={[styles.affectedPill, { borderColor: palette.border }]}
                        testID="affected-item-pill"
                      >
                        <Text style={[styles.affectedPillText, { color: palette.text }]}>
                          {aff.label}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                {iss.code !== 'tight_over_loose_layering' &&
                  Boolean(translatedMessage) &&
                  idx > 0 &&
                  translatedMessage !== translateIssueMessage(issues[0]) && (
                    <Text style={[styles.issueSubMsg, { color: palette.text }]}>
                      {translatedMessage}
                    </Text>
                )}

                {Boolean(translatedAction) && (
                  <Text style={[styles.issueActionText, { color: palette.subtext }]}>
                    {translatedAction}
                  </Text>
                )}

                {reps.length > 0 && (
                  <View style={[styles.swapChipsRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <View style={[styles.swapLabelWrap, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                      <Lucide.ArrowRightLeft size={11} color={palette.subtext} />
                      <Text style={[styles.swapChipsLabel, { color: palette.subtext }]}>
                        {isAddAction
                          ? t('aesthetics.quickAdd', { defaultValue: 'Add from closet:' })
                          : t('aesthetics.quickSwap', { defaultValue: 'Try instead:' })}
                      </Text>
                    </View>
                    {reps.slice(0, 4).map((rep: any) => {
                      const repRole = rep.role || targetRole;
                      const thumbUri = rep.image_url ? resolveImageUrl(rep.image_url) : null;
                      const isRepAdd = rep.action_type === 'add' || isAddAction;
                      const chipBody = (
                        <>
                          {thumbUri ? (
                            <Image
                              source={{ uri: thumbUri }}
                              style={{ width: 16, height: 16, borderRadius: 3, backgroundColor: '#F3F4F6' }}
                              contentFit="cover"
                            />
                          ) : isRepAdd ? (
                            <Lucide.PlusCircle size={11} color="#10B981" />
                          ) : (
                            <Lucide.CheckCircle2 size={11} color="#10B981" />
                          )}
                          <Text
                            style={[styles.swapChipText, { color: palette.text }]}
                            numberOfLines={1}
                          >
                            {rep.name}
                          </Text>
                          {Boolean(rep.fit) && (
                            <View style={styles.fitBadge}>
                              <Text style={styles.fitBadgeText}>
                                {t(`aesthetics.fitLevels.${String(rep.fit).toLowerCase()}`, {
                                  defaultValue: String(rep.fit),
                                }).toUpperCase()}
                              </Text>
                            </View>
                          )}
                        </>
                      );
                      if (onReplaceItem && repRole) {
                        return (
                          <TouchableOpacity
                            key={rep.id || rep.closet_item_id || rep.name}
                            style={[
                              styles.swapChipBtn,
                              {
                                backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                                borderColor: palette.border,
                                flexDirection: isRtl ? 'row-reverse' : 'row',
                              },
                            ]}
                            onPress={() => onReplaceItem(repRole, rep.rawItem || rep, iss)}
                            activeOpacity={0.75}
                          >
                            {chipBody}
                          </TouchableOpacity>
                        );
                      }
                      return (
                        <View
                          key={rep.id || rep.closet_item_id || rep.name}
                          style={[
                            styles.swapChipBtn,
                            {
                              backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                              borderColor: palette.border,
                              flexDirection: isRtl ? 'row-reverse' : 'row',
                            },
                          ]}
                        >
                          {chipBody}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      {Boolean(localizedGapNote) && (
        <View
          style={[
            styles.gapNoteRow,
            {
              borderTopColor: palette.divider,
              flexDirection: isRtl ? 'row-reverse' : 'row',
            },
          ]}
          testID="wardrobe-gap-note"
        >
          <Lucide.Sparkles size={13} color={palette.icon} style={{ marginTop: 2 }} />
          <Text style={[styles.gapNoteText, { color: palette.text }]}>{localizedGapNote}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  compactPill: {
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  compactText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 11,
    flexShrink: 1,
  },
  compactDetailsLink: {
    fontFamily: fonts.bodyBold,
    fontSize: 10.5,
    textDecorationLine: 'underline',
  },
  container: {
    width: '100%',
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.xs,
  },
  headerRow: {
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  headerLeft: {
    flex: 1,
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  headerTextCol: {
    flex: 1,
    gap: 3,
  },
  headingRow: {
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  headingText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs + 0.5,
  },
  scoreBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  scoreBadgeText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 10,
  },
  summaryText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs - 0.5,
    lineHeight: 17,
  },
  toggleBtn: {
    padding: 4,
  },
  issuesList: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  issueItem: {
    gap: 3,
  },
  issueTitleRow: {
    alignItems: 'center',
    gap: 6,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  issueTitleText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs - 0.5,
    flex: 1,
  },
  affectedRow: {
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    paddingStart: 12,
  },
  affectedLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
  },
  affectedPill: {
    backgroundColor: 'rgba(255,255,255,0.82)',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  affectedPillText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10,
  },
  issueSubMsg: {
    fontFamily: fonts.body,
    fontSize: 11,
    paddingStart: 12,
    lineHeight: 16,
    opacity: 0.9,
  },
  issueActionText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    paddingStart: 12,
    lineHeight: 16,
  },
  swapChipsRow: {
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingStart: 12,
    paddingTop: 4,
  },
  swapLabelWrap: {
    alignItems: 'center',
    gap: 4,
  },
  swapChipsLabel: {
    fontFamily: fonts.bodyMedium,
    fontSize: 10.5,
  },
  swapChipBtn: {
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radii.full,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  swapChipText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 10.5,
    maxWidth: 130,
  },
  fitBadge: {
    backgroundColor: '#D1FAE5',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  fitBadgeText: {
    fontFamily: fonts.bodyBold,
    fontSize: 9,
    color: '#065F46',
  },
  gapNoteRow: {
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'flex-start',
    gap: 6,
  },
  gapNoteText: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 16,
  },
});

export default OutfitAestheticNotice;
