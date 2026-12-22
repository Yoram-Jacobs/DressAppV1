/**
 * apps/mobile/src/screens/stylist/StylistScreen.tsx
 *
 * Full-featured AI Stylist Suite with 4 Core Tabs:
 *   1. 💬 Chat: Conversational AI stylist with chat history, audio mic, quick prompts, and look cards
 *   2. ☀️ Daily Look: Weather-based daily outfit proposal, occasion recommendations, and rationale
 *   3. 🧩 Outfit Planner: 4-slot canvas with locking, wardrobe harmony shuffler, and item swap picker
 *   4. 👗 Try On: Dynamic virtual fitting room with real-time garment layering over SVG avatar
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  I18nManager,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import type { StylistStackParamList } from '@mobile/navigation/types';

import { StylistChatView, StylistOutfitCard } from '@mobile/components/stylist/StylistChatView';
import { DailySuggestionView } from '@mobile/components/stylist/DailySuggestionView';
import { OutfitPlannerView, PlannerSlotItem } from '@mobile/components/stylist/OutfitPlannerView';
import { VirtualTryOnView, TryOnItem } from '@mobile/components/stylist/VirtualTryOnView';
import { HelpFloater } from '@mobile/components/help';
import { PageHeroBanner } from '@mobile/components/common';
import { LanguagePicker } from '@mobile/components/LanguagePicker';
import { resolveImageUrl } from '@mobile/lib/imageUtils';

type StylistTab = 'chat' | 'daily' | 'planner' | 'tryon';

export function StylistScreen() {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<NativeStackNavigationProp<StylistStackParamList, 'Stylist'>>();
  const route = useRoute<any>();

  const [activeTab, setActiveTab] = useState<StylistTab>(route.params?.tab || 'chat');
  const [previousTab, setPreviousTab] = useState<StylistTab>('daily');
  const [previousScreen, setPreviousScreen] = useState<string | null>(
    route.params?.previousScreen || route.params?.fromScreen || null
  );
  const [tryOnOutfitData, setTryOnOutfitData] = useState<any>(route.params?.outfit || null);
  const [tryOnOutfit, setTryOnOutfit] = useState<TryOnItem[]>([]);
  const [editingProposal, setEditingProposal] = useState<any | null>(null);

  React.useEffect(() => {
    if (route.params?.previousScreen || route.params?.fromScreen) {
      setPreviousScreen(route.params.previousScreen || route.params.fromScreen);
    }
    if (route.params?.tab) {
      if (route.params.tab === 'tryon') {
        if (route.params?.previousTab) {
          setPreviousTab(route.params.previousTab);
        } else if (!previousTab) {
          setPreviousTab('daily');
        }
      }
      setActiveTab(route.params.tab);
    }
    if (route.params?.outfit) {
      setTryOnOutfitData(route.params.outfit);
      const raw = Array.isArray(route.params.outfit)
        ? route.params.outfit
        : (route.params.outfit.garments || route.params.outfit.items || []);

      setTryOnOutfit(
        raw.map((g: any, idx: number) => ({
          id: g.id || g.closet_item_id || `try_${idx}`,
          closet_item_id: g.closet_item_id || g.id,
          name: g.name || g.title,
          role: g.role || g.category,
          category: g.category || g.role,
          sub_category: g.sub_category || g.subcategory,
          color: g.color || (Array.isArray(g.colors) && g.colors[0]?.name) || undefined,
          image_url: resolveImageUrl(g.image_url || g.thumbnail_data_url),
        }))
      );
    }
  }, [route.params]);

  const handleSelectOutfitForTryOn = (outfit: StylistOutfitCard) => {
    setTryOnOutfitData(outfit);
    const raw = outfit.garments ?? outfit.items ?? [];
    const items: TryOnItem[] = (raw as any[]).map((g: any, idx: number) => ({
      id: g.id || g.closet_item_id || `try_${idx}`,
      closet_item_id: g.closet_item_id || g.id,
      name: g.name || g.title,
      role: g.role || g.category,
      category: g.category || g.role,
      sub_category: g.sub_category || g.subcategory,
      color: g.color || (Array.isArray(g.colors) && g.colors[0]?.name) || undefined,
      image_url: resolveImageUrl(g.image_url || g.thumbnail_data_url),
    }));
    setTryOnOutfit(items);
    setPreviousScreen(null);
    setPreviousTab('chat');
    setActiveTab('tryon');
  };

  const handleSelectPlannerForTryOn = (slots: PlannerSlotItem[]) => {
    const items: TryOnItem[] = slots.map((s) => ({
      id: s.id,
      closet_item_id: s.id,
      name: s.name,
      role: s.category,
      category: s.category,
      color: s.color,
      image_url: resolveImageUrl(s.image_url),
    }));
    setTryOnOutfitData({
      name: 'Custom Planner Look',
      style: 'Casual',
      garments: items,
    });
    setTryOnOutfit(items);
    setPreviousScreen(null);
    setPreviousTab('planner');
    setActiveTab('tryon');
  };

  const handleSelectSavedOutfitFromPlanner = (outfit: any) => {
    setTryOnOutfitData(outfit);
    const raw = outfit?.garments ?? outfit?.items ?? [];
    const items: TryOnItem[] = (raw as any[]).map((g: any, idx: number) => ({
      id: g.id || g.closet_item_id || `try_${idx}`,
      closet_item_id: g.closet_item_id || g.id,
      name: g.name || g.title,
      role: g.role || g.category,
      category: g.category || g.role,
      sub_category: g.sub_category || g.subcategory,
      color: g.color || (Array.isArray(g.colors) && g.colors[0]?.name) || undefined,
      image_url: resolveImageUrl(g.clean_image_url || g.image_url || g.thumbnail_data_url),
    }));
    setTryOnOutfit(items);
    setPreviousScreen(null);
    setPreviousTab('planner');
    setActiveTab('tryon');
  };

  const handleEditProposalInPlanner = (
    target: any,
    targetDateStr: string,
    swapTargets?: Array<{ slotType: string; closetItemId?: string; index: number }>,
    overrides?: { name?: string; description?: string }
  ) => {
    if (!target) return;
    const isDailySource = Boolean(target.isDailyProposal || target.proposal_raw);
    const sourceObj = isDailySource ? (target.proposal_raw || target) : target;
    const normalizedItems =
      Array.isArray(target.garments) && target.garments.length > 0
        ? target.garments
        : Array.isArray(sourceObj.items)
          ? sourceObj.items
          : Array.isArray(sourceObj.garments)
            ? sourceObj.garments
            : [];
    const resolvedTitle = overrides?.name ?? sourceObj.title ?? sourceObj.name ?? target.name ?? '';
    const resolvedDesc = overrides?.description ?? sourceObj.description ?? target.description ?? '';
    setEditingProposal({
      ...sourceObj,
      id: sourceObj.id || target.id,
      sourceType: isDailySource ? 'daily_proposal' : 'saved_outfit',
      title: resolvedTitle,
      name: resolvedTitle,
      description: resolvedDesc,
      items: normalizedItems,
      garments: normalizedItems,
      date: targetDateStr || sourceObj.date || target?.usage?.date,
      swapTargets: Array.isArray(swapTargets) && swapTargets.length > 0 ? swapTargets : null,
      loadToken: Date.now(),
    });
    setActiveTab('planner');
  };

  const handleBack = () => {
    if (activeTab === 'tryon') {
      if (previousScreen) {
        const target = previousScreen;
        setPreviousScreen(null);
        if (navigation.canGoBack()) {
          navigation.goBack();
        } else {
          navigation.navigate(target as any);
        }
      } else {
        setActiveTab(previousTab || 'daily');
      }
    } else {
      if (previousScreen) {
        const target = previousScreen;
        setPreviousScreen(null);
        if (navigation.canGoBack()) {
          navigation.goBack();
        } else {
          navigation.navigate(target as any);
        }
      } else if (navigation.canGoBack()) {
        navigation.goBack();
      } else {
        setActiveTab('daily');
      }
    }
  };

  const tabs: { id: StylistTab; label: string; icon: any }[] = [
    { id: 'chat', label: t('stylist.chatPanel', { defaultValue: 'AI Chat' }), icon: Lucide.MessageSquare },
    { id: 'planner', label: t('stylist.outfitPlanner', { defaultValue: 'Outfit Planner' }), icon: Lucide.Layers },
    { id: 'daily', label: t('stylist.dailySuggestion', { defaultValue: 'Daily Look' }), icon: Lucide.SunMedium },
    { id: 'tryon', label: t('stylist.virtualFitting', { defaultValue: 'Try On' }), icon: Lucide.UserCheck },
  ];

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top']}>
      {/* ── Editorial Hero Banner ───────────────────────────────────── */}
      <PageHeroBanner
        image={require('@mobile/assets/img/inner6.webp')}
        minHeight={160}
      >
        <View style={styles.bannerHeader}>
          <View style={styles.bannerTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerTitle} numberOfLines={1}>
                {t('stylist.heroTitle', { defaultValue: 'Your Personal AI Stylist' })}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <LanguagePicker variant="hero" testIdSuffix="stylist" />
              <HelpFloater screenTopic={activeTab === 'planner' ? 'dress-up' : activeTab === 'daily' ? 'scheduler-push' : 'ai-stylist'} />
              <TouchableOpacity
                style={styles.savedOutfitsBtn}
                onPress={() => navigation.navigate('Outfits')}
              accessibilityRole="button" >
                <Lucide.BookmarkCheck size={14} color="#FFFFFF" />
                <Text style={styles.savedOutfitsBtnText}>
                  {t('stylist.savedOutfits', { defaultValue: 'Saved Outfits' })}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <Text style={styles.bannerSubtitle} numberOfLines={2}>
            {t('stylist.heroDescription', {
              defaultValue: 'Get personalized outfit recommendations, style advice, and fashion inspiration tailored to your wardrobe.',
            })}
          </Text>
        </View>
      </PageHeroBanner>

      {/* Tabs Navigation Bar */}
      <View style={[styles.tabsRow, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[
                  styles.tabChip,
                  {
                    backgroundColor: isSelected ? '#1F5C45' : colors.card,
                    borderColor: isSelected ? '#1F5C45' : colors.border,
                    borderWidth: 1,
                  },
                ]}
                onPress={() => {
                  if (tab.id === 'tryon') {
                    setPreviousTab(activeTab === 'tryon' ? 'daily' : activeTab);
                  }
                  setActiveTab(tab.id);
                }}
                activeOpacity={0.8}
              accessibilityRole="button" >
                <Icon size={14} color={isSelected ? '#FFFFFF' : colors.mutedFg} />
                <Text
                  style={[
                    styles.tabChipText,
                    {
                      color: isSelected ? '#FFFFFF' : colors.foreground,
                      fontFamily: isSelected ? fonts.bodyBold : fonts.bodyMedium,
                    },
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Tab Views */}
      <View style={styles.tabContent}>
        {activeTab === 'chat' && (
          <StylistChatView onSelectOutfitForTryOn={handleSelectOutfitForTryOn} />
        )}
        {activeTab === 'daily' && (
          <DailySuggestionView
            onEditInPlanner={handleEditProposalInPlanner}
            onTryOn={(outfit: any) => {
              const outfitObj = outfit?.garments || outfit?.items ? outfit : { name: 'Daily Look', garments: outfit };
              const garments = outfitObj.garments || outfitObj.items || [];
              setTryOnOutfitData(outfitObj);
              setTryOnOutfit(
                garments.map((g: any, idx: number) => ({
                  id: g.id || g.closet_item_id || `try_${idx}`,
                  closet_item_id: g.closet_item_id || g.id,
                  name: g.name || g.title,
                  role: g.role || g.category,
                  category: g.category || g.role,
                  sub_category: g.sub_category || g.subcategory,
                  color: g.color || (Array.isArray(g.colors) && g.colors[0]?.name) || undefined,
                  image_url: resolveImageUrl(g.image_url || g.thumbnail_data_url),
                }))
              );
              setPreviousScreen(null);
              setPreviousTab('daily');
              setActiveTab('tryon');
            }}
          />
        )}
        {activeTab === 'planner' && (
          <OutfitPlannerView
            onTryOn={handleSelectPlannerForTryOn}
            onSelectSavedOutfit={handleSelectSavedOutfitFromPlanner}
            editingProposal={editingProposal}
            onClearEditingProposal={() => setEditingProposal(null)}
            onDailyUpdateSuccess={() => {
              setEditingProposal(null);
              setActiveTab('daily');
            }}
            onSavedOutfitUpdateSuccess={(updatedOutfit) => {
              setEditingProposal(null);
              if (updatedOutfit) {
                setTryOnOutfitData(updatedOutfit);
                const raw = updatedOutfit.garments ?? updatedOutfit.items ?? [];
                setTryOnOutfit(
                  (raw as any[]).map((g: any, idx: number) => ({
                    id: g.id || g.closet_item_id || `try_${idx}`,
                    closet_item_id: g.closet_item_id || g.id,
                    name: g.name || g.title,
                    role: g.role || g.category,
                    category: g.category || g.role,
                    sub_category: g.sub_category || g.subcategory,
                    color: g.color || (Array.isArray(g.colors) && g.colors[0]?.name) || undefined,
                    image_url: resolveImageUrl(g.clean_image_url || g.image_url || g.thumbnail_data_url),
                  }))
                );
              }
            }}
          />
        )}
        {activeTab === 'tryon' && (
          <VirtualTryOnView
            activeOutfit={tryOnOutfit}
            outfitData={tryOnOutfitData}
            onBack={handleBack}
            onOpenAvatarSettings={() => navigation.navigate('Avatar')}
            onDeleteSuccess={handleBack}
            onEditInPlanner={handleEditProposalInPlanner}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  bannerHeader: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  bannerTitle: {
    fontFamily: fonts.displayBold,
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  bannerSubtitle: {
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: 'rgba(255, 255, 255, 0.7)',
    marginTop: 4,
  },
  savedOutfitsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
  },
  savedOutfitsBtnText: {
    fontFamily: fonts.bodyBold,
    fontSize: fontSizes.xs - 1,
    color: '#FFFFFF',
  },
  tabsRow: {
    borderBottomWidth: 1,
    paddingVertical: 6,
  },
  tabsScroll: {
    paddingHorizontal: spacing.md,
    gap: 8,
  },
  tabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.full,
  },
  tabChipActive: {},
  tabChipText: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSizes.xs,
  },
  tabChipTextActive: {
    fontFamily: fonts.bodyBold,
  },
  tabContent: {
    flex: 1,
  },
});
