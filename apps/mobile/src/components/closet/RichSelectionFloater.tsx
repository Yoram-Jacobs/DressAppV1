/**
 * apps/mobile/src/components/closet/RichSelectionFloater.tsx
 *
 * In-flow horizontal multi-action bar for Closet Studio batch operations.
 * Sits directly above the garment grid/list (never overlapping garments,
 * filter pills, view-mode toggles, or the bottom camera FAB).
 *   - Selected count badge (✔ N)
 *   - Select All / Clear toggle (CheckSquare / Square)
 *   - Complete Outfit AI magic wand (Sparkles)
 *   - Group selected items into sets (ListChecks)
 *   - Batch Tag items (Tag)
 *   - Batch Delete items (Trash2)
 *   - Dismiss / Exit select mode (X)
 */

import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii, shadows } from '@mobile/theme/tokens';
import { isRtl as isRtlLang } from '@mobile/lib/i18n';

export interface RichSelectionFloaterProps {
  selectedCount: number;
  totalVisibleCount: number;
  isAllSelected: boolean;
  onToggleSelectAll: () => void;
  onCompleteOutfit: () => void;
  onGroupSelected: () => void;
  onTagSelected: () => void;
  onDeleteSelected: () => void;
  onClose: () => void;
  deleting?: boolean;
}

export function RichSelectionFloater({
  selectedCount,
  totalVisibleCount: _totalVisibleCount,
  isAllSelected,
  onToggleSelectAll,
  onCompleteOutfit,
  onGroupSelected,
  onTagSelected,
  onDeleteSelected,
  onClose,
  deleting = false,
}: RichSelectionFloaterProps) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());

  const hasSelection = selectedCount > 0;
  const canGroup = selectedCount >= 2;

  return (
    <View
      testID="closet-selection-action-bar"
      style={[
        styles.barContainer,
        {
          flexDirection: isRtl ? 'row-reverse' : 'row',
          backgroundColor: isDark ? '#18181B' : '#FFFFFF',
          borderColor: colors.border,
        },
      ]}
    >
      {/* 1. Counter Badge */}
      <TouchableOpacity
        style={[
          styles.countBadge,
          { flexDirection: isRtl ? 'row-reverse' : 'row' },
        ]}
        onPress={onToggleSelectAll}
        activeOpacity={0.7}
        accessibilityLabel={t('closet.selectedCount', {
          count: selectedCount,
          defaultValue: '{{count}} selected',
        })}
      >
        <Lucide.CheckCircle2 size={16} color={colors.accent} />
        <Text style={[styles.countText, { color: colors.foreground }]}>
          {selectedCount}
        </Text>
      </TouchableOpacity>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* Center Action Icons */}
      <View
        style={[
          styles.actionsGroup,
          { flexDirection: isRtl ? 'row-reverse' : 'row' },
        ]}
      >
        {/* 2. Select All / Clear */}
        <TouchableOpacity
          style={styles.actionBtn}
          onPress={onToggleSelectAll}
          activeOpacity={0.7}
          accessibilityLabel={
            isAllSelected
              ? t('common.clear', { defaultValue: 'Clear' })
              : t('common.selectAll', { defaultValue: 'Select All' })
          }
        >
          {isAllSelected ? (
            <Lucide.Square size={18} color={colors.foreground} />
          ) : (
            <Lucide.CheckSquare size={18} color={colors.foreground} />
          )}
        </TouchableOpacity>

        {/* 3. Magic Wand (Outfit Completion) */}
        <TouchableOpacity
          style={[styles.actionBtn, !hasSelection && styles.disabledBtn]}
          onPress={onCompleteOutfit}
          disabled={!hasSelection}
          activeOpacity={0.7}
          accessibilityLabel={t('outfitCompletion.cta', { defaultValue: 'Complete Look' })}
        >
          <View
            style={
              hasSelection
                ? [styles.iconCircle, { backgroundColor: 'rgba(31, 111, 107, 0.12)' }]
                : null
            }
          >
            <Lucide.Sparkles
              size={18}
              color={hasSelection ? colors.accent : colors.mutedFg}
            />
          </View>
        </TouchableOpacity>

        {/* 4. Group Selected Items (Coordinated Set) */}
        <TouchableOpacity
          style={[styles.actionBtn, !canGroup && styles.disabledBtn]}
          onPress={onGroupSelected}
          disabled={!canGroup}
          activeOpacity={0.7}
          accessibilityLabel={t('closet.groupSelected', { defaultValue: 'Group' })}
        >
          <View
            style={
              canGroup
                ? [styles.iconCircle, { backgroundColor: isDark ? '#27272a' : '#f4f4f5' }]
                : null
            }
          >
            <Lucide.ListChecks
              size={18}
              color={canGroup ? colors.foreground : colors.mutedFg}
            />
          </View>
        </TouchableOpacity>

        {/* 5. Batch Tag Items */}
        <TouchableOpacity
          style={[styles.actionBtn, !hasSelection && styles.disabledBtn]}
          onPress={onTagSelected}
          disabled={!hasSelection}
          activeOpacity={0.7}
          accessibilityLabel={t('closet.tagSelected', { defaultValue: 'Tag' })}
        >
          <View
            style={
              hasSelection
                ? [styles.iconCircle, { backgroundColor: isDark ? '#27272a' : '#f4f4f5' }]
                : null
            }
          >
            <Lucide.Tag
              size={17}
              color={hasSelection ? colors.foreground : colors.mutedFg}
            />
          </View>
        </TouchableOpacity>

        {/* 6. Batch Delete Items */}
        <TouchableOpacity
          style={[
            styles.actionBtn,
            styles.deleteBtn,
            !hasSelection && styles.disabledDeleteBtn,
          ]}
          onPress={onDeleteSelected}
          disabled={!hasSelection || deleting}
          activeOpacity={0.8}
          accessibilityLabel={t('common.delete', { defaultValue: 'Delete' })}
        >
          {deleting ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <Lucide.Trash2 size={17} color="#FFF" />
          )}
        </TouchableOpacity>
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* 7. Close / Exit Select Mode */}
      <TouchableOpacity
        style={styles.closeBtn}
        onPress={onClose}
        activeOpacity={0.7}
        accessibilityLabel={t('common.cancel', { defaultValue: 'Cancel' })}
      >
        <Lucide.X size={18} color={colors.mutedFg} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  barContainer: {
    marginHorizontal: spacing[4],
    marginTop: spacing[2],
    marginBottom: spacing[1],
    paddingHorizontal: spacing[2.5],
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
    ...shadows.sm,
    elevation: 3,
  },
  countBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 4,
    minWidth: 36,
  },
  countText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.sm,
  },
  divider: {
    width: 1,
    height: 22,
  },
  actionsGroup: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'space-evenly',
    gap: 2,
  },
  actionBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledBtn: {
    opacity: 0.35,
  },
  deleteBtn: {
    backgroundColor: '#ef4444',
  },
  disabledDeleteBtn: {
    backgroundColor: '#fca5a5',
    opacity: 0.5,
  },
  closeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
});
