/**
 * apps/mobile/src/screens/me/SuitcaseScreen.tsx
 *
 * Full-featured Suitcase & Travel Packing Assistant — full parity with apps/web/src/pages/Suitcase.jsx.
 * Supports:
 *   - Top tabs: Active Trip ('suitcase') & Traveling Archive ('archive') with multi-select delete
 *   - 3-state trip workflow: 'gathering' -> 'reviewing' -> 'active' + Reset / Unpack
 *   - Debounced planning auto-save, date entry + quick duration chips, all 5 trip purposes
 *   - Modesty & Safety Alert Banner, Outfits w/ 3D Avatar Layering + Full-Screen Split Modal
 *   - Categorized Packing Checklist w/ Add from Closet, Replacement Suggestions, Add Purchase, Closet Sync
 *   - Local Shopping Advisor (Top 3) + Missing Clothing Items Gaps + GPS Location Simulator
 *   - Conversational Suitcase AI Assistant with auto-field sync and live regeneration
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  I18nManager,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts } from '@mobile/theme/tokens';
import { api } from '@mobile/lib/api';
import { isRtl as isRtlLang } from '@mobile/lib/i18n';
import {
  SuitcaseArchive,
  SuitcaseOutfit,
  suitcaseStore,
  useSuitcaseStore,
} from '@mobile/lib/stores/suitcaseStore';
import { closetStore, useClosetStore } from '@mobile/lib/stores/closetStore';
import { useUserStore } from '@mobile/lib/stores';
import { buildSuitcaseChatPayload, buildSuitcasePackPayload } from '@dressapp/api-client';
import { DressingRoom3DModal } from '@mobile/components/stylist/DressingRoom3DModal';
import { buildSuitcase3DData } from '@mobile/components/suitcase/SuitcaseOutfitCanvas';
import { PageHeroBanner } from '@mobile/components/common';
import { LanguagePicker } from '@mobile/components/LanguagePicker';
import { ScrollToTopFloater } from '@mobile/components/common/ScrollToTopFloater';
import { useScreenScrollRestoration } from '@mobile/hooks/useScreenScrollRestoration';
import {
  formatChecklistItemTitle,
  PURPOSE_OPTIONS,
  addDaysIso,
  computeCountdownText,
  computeTripDays,
  findClosetMatch,
  getGroupedCategory,
  isValidIsoDate,
  normalizeDateString,
  normalizePackingChecklistItem,
  todayIsoDate,
} from '@mobile/lib/suitcaseHelpers';
import {
  applySuitcaseChecklistSwap,
  applySuitcaseOutfitPieceSwap,
} from '@dressapp/api-client';
import {
  AddFromClosetModal,
  ArchiveDetailModal,
  FullScreenOutfitModal,
  SimulateLocationModal,
} from '@mobile/components/suitcase/SuitcaseModals';
import {
  ChecklistAccordionSection,
  LocalAdvisorAccordionSection,
  MissingItemsAccordionSection,
  ModestySafetyBanner,
  OutfitsAccordionSection,
} from '@mobile/components/suitcase/SuitcaseSections';

const QUICK_DURATIONS = [3, 5, 7, 10, 14] as const;

function renderPurposeIcon(purpose: string, color: string) {
  switch (purpose) {
    case 'business':
      return <Lucide.Briefcase size={15} color={color} />;
    case 'pleasure':
      return <Lucide.Umbrella size={15} color={color} />;
    case 'safari':
      return <Lucide.Compass size={15} color={color} />;
    case 'camping':
      return <Lucide.Tent size={15} color={color} />;
    case 'tracking':
      return <Lucide.Mountain size={15} color={color} />;
    default:
      return <Lucide.Briefcase size={15} color={color} />;
  }
}

export function SuitcaseScreen() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang((i18n.language || 'en').split('-')[0].toLowerCase());
  const { colors } = useTheme();
  const navigation = useNavigation<any>();

  const suitcaseState = useSuitcaseStore();
  const { items: closetItems } = useClosetStore({ prewarm: true });
  const { user } = useUserStore();

  const {
    activeSuitcase,
    packingData,
    viewState,
    messages,
    archives,
    archiveLoading,
    formDraft,
    loading,
  } = suitcaseState;

  const [activeTab, setActiveTab] = useState<'suitcase' | 'archive'>('suitcase');
  const [refreshing, setRefreshing] = useState(false);

  // Gathering Form Fields (hydrated from store formDraft)
  const [destinations, setDestinations] = useState(formDraft?.destinations || '');
  const [purpose, setPurpose] = useState(formDraft?.purpose || 'pleasure');
  const [departureTime, setDepartureTime] = useState(
    normalizeDateString(formDraft?.departure_time)
  );
  const [returnTime, setReturnTime] = useState(normalizeDateString(formDraft?.return_time));
  const [preferredStyle, setPreferredStyle] = useState(formDraft?.preferred_style || '');
  const [notes, setNotes] = useState(formDraft?.notes || '');

  // Action & Loading states
  const [packingLoading, setPackingLoading] = useState(false);
  const [refining, setRefining] = useState(false);
  const [deletingAction, setDeletingAction] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [deletedCategories, setDeletedCategories] = useState<Set<string>>(() => new Set());

  // Archive selection states
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedArchives, setSelectedArchives] = useState<string[]>([]);
  const [selectedArchive, setSelectedArchive] = useState<SuitcaseArchive | null>(null);

  // Modals
  const [closetDialogOpen, setClosetDialogOpen] = useState(false);
  const [dialogFilterCategory, setDialogFilterCategory] = useState<string>('all');
  const [swapTarget, setSwapTarget] = useState<{
    mode: 'checklist' | 'outfit';
    item?: any;
    outfitIndex?: number;
    pieceIndex?: number;
    piece?: any;
    outfit?: SuitcaseOutfit;
    label: string;
    currentItemId?: string;
    allowAlreadyPacked?: boolean;
  } | null>(null);
  const [fullscreenOutfit, setFullscreenOutfit] = useState<SuitcaseOutfit | null>(null);
  const [tryOn3DOutfit, setTryOn3DOutfit] = useState<SuitcaseOutfit | null>(null);
  const tryOn3DData = useMemo(
    () =>
      tryOn3DOutfit
        ? buildSuitcase3DData(
            tryOn3DOutfit,
            closetItems,
            t('suitcase.defaultOutfitName', { defaultValue: 'Outfit' })
          )
        : null,
    [tryOn3DOutfit, closetItems, t]
  );
  const [showSimModal, setShowSimModal] = useState(false);
  const [simLocation, setSimLocation] = useState('');
  const [simulating, setSimulating] = useState(false);

  // Scroll + Focus Refs
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const chatInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const { onScroll: onRestorationScroll, scrollToTop: restorationScrollToTop } =
    useScreenScrollRestoration('Suitcase', scrollViewRef);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasHydratedRef = useRef(false);

  const handleScroll = useCallback(
    (e: any) => {
      onRestorationScroll(e);
      const y = e?.nativeEvent?.contentOffset?.y ?? 0;
      setShowScrollTop((prev) => (y > 250 ? (prev ? prev : true) : prev ? false : prev));
    },
    [onRestorationScroll]
  );

  // Prewarm store on mount
  useEffect(() => {
    suitcaseStore.prewarm(t, i18n.language);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync language changes to default welcome chat message
  useEffect(() => {
    const welcome = t('suitcase.welcomeChat', {
      defaultValue:
        'Hello! I am your Suitcase Assistant. Where are we traveling, and what is the plan? You can use the inputs above or simply chat with me.',
    });
    suitcaseStore.syncWelcomeMessage(welcome);
  }, [i18n.language, t]);

  // Keep form synchronized when store hydrates from backend
  useEffect(() => {
    if (!suitcaseState.initialized) return;
    if (!hasHydratedRef.current) {
      hasHydratedRef.current = true;
      if (formDraft?.destinations) setDestinations(formDraft.destinations);
      if (formDraft?.purpose) setPurpose(formDraft.purpose);
      if (formDraft?.departure_time) setDepartureTime(normalizeDateString(formDraft.departure_time));
      if (formDraft?.return_time) setReturnTime(normalizeDateString(formDraft.return_time));
      if (formDraft?.preferred_style) setPreferredStyle(formDraft.preferred_style);
      if (formDraft?.notes) setNotes(formDraft.notes);
    }
  }, [suitcaseState.initialized, formDraft]);

  // Keep store draft updated on field edits
  useEffect(() => {
    suitcaseStore.setFormDraft({
      destinations,
      purpose,
      departure_time: departureTime,
      return_time: returnTime,
      preferred_style: preferredStyle,
      notes,
    });
  }, [destinations, purpose, departureTime, returnTime, preferredStyle, notes]);

  // Debounced auto-save during 'gathering' phase (matches Web Suitcase.jsx)
  useEffect(() => {
    if (viewState !== 'gathering' || !suitcaseState.initialized) return;
    const hasMeaningfulInput =
      destinations.trim() !== '' ||
      departureTime !== '' ||
      returnTime !== '' ||
      preferredStyle.trim() !== '' ||
      notes.trim() !== '';
    if (!hasMeaningfulInput) return;

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      api
        .saveSuitcaseActive({
          destinations: destinations || '',
          purpose: purpose || 'pleasure',
          departure_time: departureTime
            ? `${normalizeDateString(departureTime)}T09:00:00Z`
            : new Date().toISOString(),
          return_time: returnTime
            ? `${normalizeDateString(returnTime)}T20:00:00Z`
            : addDaysIso(todayIsoDate(), 5) + 'T20:00:00Z',
          preferred_style: preferredStyle || '',
          notes: notes || '',
          packing_list: [],
          outfits: [],
          status: 'planning',
          is_active: false,
        })
        .catch(() => {});
    }, 1200);

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [
    viewState,
    suitcaseState.initialized,
    destinations,
    purpose,
    departureTime,
    returnTime,
    preferredStyle,
    notes,
  ]);

  // Android hardware back closes open modals first
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tryOn3DOutfit) {
        setTryOn3DOutfit(null);
        return true;
      }
      if (closetDialogOpen) {
        setClosetDialogOpen(false);
        return true;
      }
      if (fullscreenOutfit) {
        setFullscreenOutfit(null);
        return true;
      }
      if (showSimModal) {
        setShowSimModal(false);
        return true;
      }
      if (selectedArchive) {
        setSelectedArchive(null);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [tryOn3DOutfit, closetDialogOpen, fullscreenOutfit, showSimModal, selectedArchive]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await suitcaseStore.prewarm(t, i18n.language);
      await suitcaseStore.refreshArchives();
    } finally {
      setRefreshing(false);
    }
  }, [t, i18n.language]);

  const navigateToItemDetail = useCallback(
    (itemId: string) => {
      navigation.navigate('ItemDetail', { itemId });
    },
    [navigation]
  );

  const navigateToAddPurchase = useCallback(() => {
    navigation.navigate('ClosetTab', { screen: 'ClosetAdd' });
  }, [navigation]);

  // Quick duration pill handler — populates departure (if needed) + returnTime ISO string
  const selectedDaysCount = useMemo(
    () => computeTripDays(departureTime, returnTime),
    [departureTime, returnTime]
  );

  const handleSelectQuickDuration = (days: number) => {
    const start = isValidIsoDate(departureTime) ? normalizeDateString(departureTime) : todayIsoDate();
    if (!isValidIsoDate(departureTime)) setDepartureTime(start);
    setReturnTime(addDaysIso(start, days));
  };

  // Pack / Generate curation ('gathering' -> 'reviewing')
  const handlePack = async (override?: any) => {
    const dDest = (override?.destinations ?? destinations).trim();
    const dDep = normalizeDateString(override?.departure_time ?? departureTime);
    const dRet = normalizeDateString(override?.return_time ?? returnTime);
    const dPurp = override?.purpose ?? purpose;
    const dStyle = override?.preferred_style ?? preferredStyle;
    const dNotes = override?.notes ?? notes;

    if (!dDest) {
      Alert.alert(
        t('suitcase.destinationRequired', { defaultValue: 'Destination required' }),
        t('suitcase.fillDestination', { defaultValue: 'Please fill in Destinations.' })
      );
      return;
    }
    if (!isValidIsoDate(dDep)) {
      Alert.alert(
        t('suitcase.tripDates', { dep: '', ret: '', defaultValue: 'Trip Dates' }),
        t('suitcase.fillDeparture', { defaultValue: 'Please select a Departure date (YYYY-MM-DD).' })
      );
      return;
    }
    if (!isValidIsoDate(dRet)) {
      Alert.alert(
        t('suitcase.tripDates', { dep: '', ret: '', defaultValue: 'Trip Dates' }),
        t('suitcase.fillReturn', { defaultValue: 'Please select a Return date (YYYY-MM-DD).' })
      );
      return;
    }

    setPackingLoading(true);
    try {
      const res = await api.packSuitcase({
        destinations: dDest,
        purpose: dPurp,
        departure_time: `${dDep}T09:00:00Z`,
        return_time: `${dRet}T20:00:00Z`,
        preferred_style: dStyle,
        notes: dNotes,
        language: i18n.language,
      });

      const normalizedList = Array.isArray(res?.packing_list)
        ? res.packing_list.filter(Boolean).map(normalizePackingChecklistItem)
        : [];

      suitcaseStore.setPackingData({
        ...res,
        packing_list: normalizedList,
      });
      setDeletedCategories(new Set());
      suitcaseStore.setViewState('reviewing');
    } catch (e: any) {
      Alert.alert(
        t('suitcase.errorTitle', { defaultValue: 'Suitcase Error' }),
        e?.message || t('suitcase.packError', { defaultValue: 'Stylist packing generator failed. Check your API configuration.' })
      );
    } finally {
      setPackingLoading(false);
    }
  };

  // Refine plan during 'reviewing'
  const handleRefine = async (guidanceText: string, overrideFields?: any) => {
    if (!guidanceText.trim()) return;
    const dDest = (overrideFields?.destinations ?? destinations).trim();
    const dPurp = overrideFields?.purpose ?? purpose;
    const dDep = normalizeDateString(overrideFields?.departure_time ?? departureTime) || todayIsoDate();
    const dRet =
      normalizeDateString(overrideFields?.return_time ?? returnTime) || addDaysIso(dDep, 5);
    const dStyle = overrideFields?.preferred_style ?? preferredStyle;
    const baseNotes = overrideFields?.notes ?? notes;

    const newNotes = baseNotes
      ? `${baseNotes}\nRefinement: ${guidanceText.trim()}`
      : guidanceText.trim();
    setNotes(newNotes);
    setRefining(true);
    try {
      const res = await api.packSuitcase(
        buildSuitcasePackPayload({
          destinations: dDest,
          purpose: dPurp,
          departure_time: `${dDep}T09:00:00Z`,
          return_time: `${dRet}T20:00:00Z`,
          preferred_style: dStyle,
          notes: newNotes,
          current_outfits: packingData?.outfits,
          current_packing_list: packingData?.packing_list,
          language: i18n.language,
        })
      );
      const normalizedList = Array.isArray(res?.packing_list)
        ? res.packing_list.filter(Boolean).map(normalizePackingChecklistItem)
        : [];
      suitcaseStore.setPackingData({ ...res, packing_list: normalizedList });
      setDeletedCategories(new Set());
      suitcaseStore.setViewState('reviewing');
      Alert.alert(
        t('suitcase.title', { defaultValue: 'Suitcase' }),
        t('suitcase.refined', { defaultValue: 'Packing list refined with your updates!' })
      );
    } catch {
      Alert.alert(
        t('suitcase.errorTitle', { defaultValue: 'Error' }),
        t('suitcase.refineError', { defaultValue: 'Refinement failed.' })
      );
    } finally {
      setRefining(false);
    }
  };

  const handleRefineClick = () => {
    suitcaseStore.setMessages((prev) => [
      ...prev,
      {
        role: 'assistant',
        text: t('suitcase.askRefineGuidance', {
          defaultValue: 'What would you like to refine in your packing list?',
        }),
      },
    ]);
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
      chatInputRef.current?.focus();
    }, 150);
  };

  // Approve & Lock active suitcase ('reviewing' -> 'active')
  const handleApprove = async () => {
    if (!packingData) return;
    const dep = normalizeDateString(departureTime) || todayIsoDate();
    const ret = normalizeDateString(returnTime) || addDaysIso(dep, 5);
    try {
      const res = await api.approveSuitcase({
        destinations,
        purpose,
        departure_time: `${dep}T09:00:00Z`,
        return_time: `${ret}T20:00:00Z`,
        preferred_style: preferredStyle,
        notes,
        packing_list: (packingData.packing_list || []).map((p) => ({
          ...p,
          checked: Boolean(p.checked),
        })),
        outfits: packingData.outfits || [],
        danger_zones_info: packingData.danger_zones_info || '',
        cultural_guidelines: packingData.cultural_guidelines || '',
        local_fashion_stores: packingData.local_fashion_stores || [],
        missing_items: packingData.missing_items || [],
        weather_context: packingData.weather_context || null,
      });

      const savedSuitcase = res?.suitcase || {
        destinations,
        purpose,
        departure_time: `${dep}T09:00:00Z`,
        return_time: `${ret}T20:00:00Z`,
        preferred_style: preferredStyle,
        notes,
        packing_list: packingData.packing_list || [],
        outfits: packingData.outfits || [],
        danger_zones_info: packingData.danger_zones_info || '',
        cultural_guidelines: packingData.cultural_guidelines || '',
        local_fashion_stores: packingData.local_fashion_stores || [],
        missing_items: packingData.missing_items || [],
        weather_context: packingData.weather_context || null,
        is_active: true,
      };

      suitcaseStore.updateActiveSuitcase(savedSuitcase);
      suitcaseStore.setViewState('active');

      // Sync packed items in closetStore
      for (const p of packingData.packing_list || []) {
        if (p?.checked && p.id) {
          const cItem = closetItems.find((it) => String(it.id) === String(p.id));
          if (cItem) closetStore.upsert({ ...cItem, in_suitcase: true });
        }
      }

      Alert.alert(
        t('suitcase.title', { defaultValue: 'Suitcase' }),
        t('suitcase.approved', { defaultValue: 'Suitcase approved and packed!' })
      );
    } catch {
      Alert.alert(
        t('suitcase.errorTitle', { defaultValue: 'Error' }),
        t('suitcase.approveError', { defaultValue: 'Approve failed' })
      );
    }
  };

  // Reset ('reviewing') or Unpack ('active') -> 'gathering'
  const handleUnpackOrReset = () => {
    const isUnpack = viewState === 'active';
    Alert.alert(
      isUnpack
        ? t('suitcase.unpackSuitcase', { defaultValue: 'Unpack Suitcase' })
        : t('suitcase.resetTrip', { defaultValue: 'Reset' }),
      isUnpack
        ? t('suitcase.unpackedSuccess', {
            defaultValue: 'Unpack all items back to your closet and archive this trip?',
          })
        : t('suitcase.resetBtn', { defaultValue: 'Reset current packing plan?' }),
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('common.confirm', { defaultValue: 'Confirm' }),
          style: 'destructive',
          onPress: async () => {
            setDeletingAction(true);
            try {
              await api.deleteSuitcaseActive({ is_unpack: isUnpack });
              for (const item of closetItems) {
                if (item.in_suitcase) closetStore.upsert({ ...item, in_suitcase: false });
              }
              closetStore.refresh({ force: true }).catch(() => {});
              suitcaseStore.updateActiveSuitcase(null);
              suitcaseStore.setPackingData(null);
              setDestinations('');
              setPurpose('pleasure');
              setDepartureTime('');
              setReturnTime('');
              setPreferredStyle('');
              setNotes('');
              setDeletedCategories(new Set());
              suitcaseStore.setViewState('gathering');
              suitcaseStore.refreshArchives().catch(() => {});

              if (isUnpack) {
                Alert.alert(
                  t('suitcase.title', { defaultValue: 'Suitcase' }),
                  t('suitcase.unpackedSuccess', {
                    defaultValue: 'Welcome back! Suitcase contents moved to Closet.',
                  })
                );
              }
            } catch {
              Alert.alert(
                t('suitcase.errorTitle', { defaultValue: 'Error' }),
                t('suitcase.unpackError', { defaultValue: 'Unpack failed.' })
              );
            } finally {
              setDeletingAction(false);
            }
          },
        },
      ]
    );
  };

  // Checklist Item Handlers (for both reviewing & active states)
  const handleToggleChecklistItem = async (itemId: string, currentChecked: boolean) => {
    if (viewState === 'reviewing') {
      if (!packingData || !Array.isArray(packingData.packing_list)) return;
      suitcaseStore.setPackingData({
        ...packingData,
        packing_list: packingData.packing_list
          .filter(Boolean)
          .map((p) => (String(p.id) === itemId ? { ...p, checked: !currentChecked } : p)),
      });
      return;
    }

    if (!activeSuitcase || !Array.isArray(activeSuitcase.packing_list)) return;
    const updatedList = activeSuitcase.packing_list
      .filter(Boolean)
      .map((p) => (String(p.id) === itemId ? { ...p, checked: !currentChecked } : p));
    suitcaseStore.updateActiveSuitcase({ ...activeSuitcase, packing_list: updatedList });

    const cItem = closetItems.find((it) => String(it.id) === itemId);
    if (cItem) closetStore.upsert({ ...cItem, in_suitcase: !currentChecked });

    try {
      await api.updateSuitcaseItemPackStatus({
        packed_ids: !currentChecked ? [itemId] : [],
        unpacked_ids: currentChecked ? [itemId] : [],
      });
    } catch {
      // Keep UI responsive even on transient failure
    }
  };

  const handleDeleteChecklistItem = async (itemId: string) => {
    if (viewState === 'reviewing') {
      if (!packingData || !Array.isArray(packingData.packing_list)) return;
      const toDelete = packingData.packing_list.find((it) => String(it?.id) === itemId);
      if (toDelete) {
        setDeletedCategories((prev) => new Set(prev).add(getGroupedCategory(toDelete.category)));
      }
      suitcaseStore.setPackingData({
        ...packingData,
        packing_list: packingData.packing_list.filter(
          (it) => it && String(it.id) !== itemId
        ),
      });
      return;
    }

    try {
      await api.deleteSuitcaseItem(itemId);
      const cItem = closetItems.find((it) => String(it.id) === itemId);
      if (cItem) closetStore.upsert({ ...cItem, in_suitcase: false });
      await suitcaseStore.prewarm(t, i18n.language);
      closetStore.refresh({ force: true }).catch(() => {});
    } catch {
      Alert.alert(
        t('suitcase.errorTitle', { defaultValue: 'Error' }),
        t('suitcase.deleteItemError', { defaultValue: 'Delete item failed.' })
      );
    }
  };

  const handleAddFromCloset = async (item: any) => {
    const itemId = String(item.id || item._id);
    const newEntry = normalizePackingChecklistItem({
      id: itemId,
      title: item.title || item.name || 'Closet item',
      category: item.category,
      checked: viewState === 'active',
      is_missing: false,
      thumbnail_data_url: item.thumbnail_data_url || null,
      reconstructed_image_url: item.reconstructed_image_url || null,
      clean_image_url: item.clean_image_url || null,
      segmented_image_url: item.segmented_image_url || null,
      original_image_url: item.original_image_url || null,
    });

    if (viewState === 'active' && activeSuitcase) {
      if ((activeSuitcase.packing_list || []).some((p) => String(p.id) === itemId)) return;
      suitcaseStore.updateActiveSuitcase({
        ...activeSuitcase,
        packing_list: [...(activeSuitcase.packing_list || []), newEntry],
      });
      const cItem = closetItems.find((it) => String(it.id) === itemId);
      if (cItem) closetStore.upsert({ ...cItem, in_suitcase: true });
      setClosetDialogOpen(false);
      try {
        await api.updateSuitcaseItemPackStatus({ packed_ids: [itemId], unpacked_ids: [] });
      } catch {}
      return;
    }

    if (packingData && Array.isArray(packingData.packing_list)) {
      if (packingData.packing_list.some((p) => String(p.id) === itemId)) return;
      suitcaseStore.setPackingData({
        ...packingData,
        packing_list: [...packingData.packing_list, newEntry],
      });
      setClosetDialogOpen(false);
    }
  };

  const openSwapForChecklistItem = (item: any) => {
    const label = formatChecklistItemTitle(item.title, item.is_missing, t, item.category);
    setSwapTarget({
      mode: 'checklist',
      item,
      label,
      currentItemId: item?.id ? String(item.id) : '',
      allowAlreadyPacked: false,
    });
    setDialogFilterCategory(getGroupedCategory(item.category) || 'all');
    setClosetDialogOpen(true);
  };

  const openSwapForOutfitPiece = (outfit: SuitcaseOutfit, pieceIndex: number, piece: any) => {
    const isActiveView = viewState === 'active';
    const list = isActiveView ? activeSuitcase?.outfits || [] : packingData?.outfits || [];
    const outfitIndex = list.findIndex(
      (o) => o === outfit || (o?.outfit_name === outfit?.outfit_name && o?.date === outfit?.date)
    );
    if (outfitIndex === -1) return;
    const match = findClosetMatch(piece, closetItems);
    const label = piece?.description || piece?.title || piece?.name || match?.title || String(piece?.role || 'item');
    setSwapTarget({
      mode: 'outfit',
      outfitIndex,
      pieceIndex,
      piece,
      outfit,
      label,
      currentItemId: String(match?.id || piece?.closet_item_id || piece?.id || ''),
      allowAlreadyPacked: true,
    });
    setDialogFilterCategory(getGroupedCategory(piece?.role || match?.category || piece?.category) || 'all');
    setClosetDialogOpen(true);
  };

  const handleSwapClosetItem = async (newItem: any) => {
    if (!swapTarget || !newItem) return;
    const target = swapTarget;
    const isActiveView = viewState === 'active';
    const source = isActiveView ? activeSuitcase : packingData;
    if (!source) return;

    const result: any =
      target.mode === 'outfit'
        ? applySuitcaseOutfitPieceSwap(
            { packingList: source.packing_list || [], outfits: source.outfits || [] },
            {
              outfitIndex: target.outfitIndex!,
              pieceIndex: target.pieceIndex!,
              oldPiece: target.piece,
            },
            newItem,
            { defaultChecked: isActiveView }
          )
        : applySuitcaseChecklistSwap(
            { packingList: source.packing_list || [], outfits: source.outfits || [] },
            target.item,
            newItem,
            { preserveChecked: true }
          );

    const refreshOpenOutfit = (nextOutfits: SuitcaseOutfit[]) => {
      if (target.mode === 'outfit' && target.outfitIndex !== undefined && nextOutfits[target.outfitIndex]) {
        const updated = nextOutfits[target.outfitIndex];
        if (fullscreenOutfit) setFullscreenOutfit(updated);
        if (tryOn3DOutfit) setTryOn3DOutfit(updated);
      } else if (fullscreenOutfit || tryOn3DOutfit) {
        const findRef = (ref: SuitcaseOutfit | null) =>
          ref ? nextOutfits.find((o) => o?.outfit_name === ref.outfit_name && o?.date === ref.date) : null;
        const nextFull = findRef(fullscreenOutfit);
        if (nextFull) setFullscreenOutfit(nextFull);
        const next3D = findRef(tryOn3DOutfit);
        if (next3D) setTryOn3DOutfit(next3D);
      }
    };

    setClosetDialogOpen(false);
    setSwapTarget(null);

    if (!isActiveView && packingData) {
      suitcaseStore.setPackingData({
        ...packingData,
        packing_list: result.packing_list,
        outfits: result.outfits,
      });
      refreshOpenOutfit(result.outfits);
      return;
    }

    if (!activeSuitcase) return;
    const prevSuitcase = activeSuitcase;
    suitcaseStore.updateActiveSuitcase({
      ...activeSuitcase,
      packing_list: result.packing_list,
      outfits: result.outfits,
    });
    refreshOpenOutfit(result.outfits);

    const newClosetDoc = closetItems.find((it) => String(it.id) === String(result.newItemId));
    const newEntry = result.packing_list.find((p: any) => String(p.id) === String(result.newItemId));
    if (newClosetDoc && newEntry?.checked) {
      closetStore.upsert({ ...newClosetDoc, in_suitcase: true });
    }
    if (result.replacedItemId && result.replacedItemId !== result.newItemId && result.removedOldFromSuitcase) {
      const oldStillPacked = result.packing_list.some(
        (p: any) => String(p.id) === String(result.replacedItemId)
      );
      if (!oldStillPacked) {
        const oldDoc = closetItems.find((it) => String(it.id) === String(result.replacedItemId));
        if (oldDoc) closetStore.upsert({ ...oldDoc, in_suitcase: false });
      }
    }

    try {
      const res: any = await (api as any).swapSuitcaseItem({
        old_item_id:
          target.mode === 'outfit'
            ? target.piece?.closet_item_id || target.piece?.id || null
            : target.item?.id || target.item?.closet_item_id || null,
        old_item_title:
          target.mode === 'outfit'
            ? target.piece?.title || target.piece?.name || target.piece?.description || null
            : target.item?.title || target.item?.name || null,
        new_item_id: String(newItem.id || newItem._id),
        scope: target.mode === 'outfit' ? 'outfit' : 'suitcase',
        outfit_index: target.mode === 'outfit' ? target.outfitIndex : null,
        piece_index: target.mode === 'outfit' ? target.pieceIndex : null,
      });
      if (res?.suitcase) {
        suitcaseStore.updateActiveSuitcase(res.suitcase);
        refreshOpenOutfit(res.suitcase.outfits || result.outfits);
      }
    } catch {
      suitcaseStore.updateActiveSuitcase(prevSuitcase);
      refreshOpenOutfit(prevSuitcase.outfits || []);
      Alert.alert(
        t('suitcase.errorTitle', { defaultValue: 'Error' }),
        t('suitcase.swapItemError', { defaultValue: 'Failed to swap item.' })
      );
    }
  };

  // GPS Simulator
  const handleSimulateLocation = async () => {
    if (!simLocation.trim()) return;
    setSimulating(true);
    try {
      const res = await api.enterSuitcaseLocation({
        location: simLocation.trim(),
        language: (i18n.language || 'en').split('-')[0].toLowerCase(),
      });
      const analysis = res?.analysis;
      Alert.alert(
        t('suitcase.gpsSimulatorTrigger', { defaultValue: 'GPS Location Simulation' }),
        t('suitcase.locationEnteredMsg', {
          location: simLocation.trim(),
          isDanger: analysis?.is_danger_zone ? 'YES' : 'NO',
          isHoly: analysis?.is_holy_place ? 'YES' : 'NO',
          defaultValue: `Location entered: ${simLocation.trim()}. Danger Zone: ${
            analysis?.is_danger_zone ? 'YES' : 'NO'
          }, Holy Place: ${analysis?.is_holy_place ? 'YES' : 'NO'}`,
        })
      );
      setShowSimModal(false);
      setSimLocation('');
      await suitcaseStore.prewarm(t, i18n.language);
    } catch {
      Alert.alert(
        t('suitcase.errorTitle', { defaultValue: 'Error' }),
        t('suitcase.simulationError', { defaultValue: 'Simulation failed.' })
      );
    } finally {
      setSimulating(false);
    }
  };

  // Suitcase AI Chat handler (supports field syncing + auto-regeneration across all 3 states)
  const handleSendChat = async () => {
    const trimmed = chatInput.trim();
    if (!trimmed || chatLoading) return;
    setChatInput('');
    const newMsgs = [...messages, { role: 'user' as const, text: trimmed }];
    suitcaseStore.setMessages(newMsgs);
    setChatLoading(true);

    try {
      const res = await api.suitcaseChat(
        buildSuitcaseChatPayload({
          destinations,
          purpose,
          preferred_style: preferredStyle,
          departure_time: departureTime,
          return_time: returnTime,
          notes,
          message: trimmed,
          language: i18n.language,
        })
      );

      suitcaseStore.setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: res?.reply || t('suitcase.chatFallback', { defaultValue: 'Updated your plan.' }) },
      ]);

      const nextDest = res?.destinations ?? destinations;
      const nextPurpose = res?.purpose ?? purpose;
      const nextStyle = res?.preferred_style ?? preferredStyle;
      const nextDep = res?.departure_time ? normalizeDateString(res.departure_time) : departureTime;
      const nextRet = res?.return_time ? normalizeDateString(res.return_time) : returnTime;
      const nextNotes = res?.notes ?? notes;

      if (res?.destinations) setDestinations(nextDest);
      if (res?.purpose) setPurpose(nextPurpose);
      if (res?.preferred_style) setPreferredStyle(nextStyle);
      if (res?.departure_time) setDepartureTime(nextDep);
      if (res?.return_time) setReturnTime(nextRet);
      if (res?.notes) setNotes(nextNotes);

      if (res?.should_regenerate) {
        const merged = {
          destinations: nextDest,
          purpose: nextPurpose,
          preferred_style: nextStyle,
          departure_time: nextDep,
          return_time: nextRet,
          notes: nextNotes,
        };

        if (viewState === 'gathering') {
          await handlePack(merged);
        } else if (viewState === 'reviewing') {
          await handleRefine(trimmed, merged);
        } else if (viewState === 'active') {
          setPackingLoading(true);
          try {
            const safeDep = nextDep || todayIsoDate();
            const safeRet = nextRet || addDaysIso(safeDep, 5);
            const gen = await api.packSuitcase(
              buildSuitcasePackPayload({
                destinations: nextDest,
                purpose: nextPurpose,
                departure_time: `${safeDep}T09:00:00Z`,
                return_time: `${safeRet}T20:00:00Z`,
                preferred_style: nextStyle,
                notes: nextNotes,
                current_outfits: activeSuitcase?.outfits,
                current_packing_list: activeSuitcase?.packing_list,
                language: i18n.language,
              })
            );
            const normalizedList = Array.isArray(gen?.packing_list)
              ? gen.packing_list.filter(Boolean).map(normalizePackingChecklistItem)
              : [];
            const approvedRes = await api.approveSuitcase({
              destinations: nextDest,
              purpose: nextPurpose,
              departure_time: `${safeDep}T09:00:00Z`,
              return_time: `${safeRet}T20:00:00Z`,
              preferred_style: nextStyle,
              notes: nextNotes,
              packing_list: normalizedList,
              outfits: gen?.outfits || [],
              danger_zones_info: gen?.danger_zones_info || '',
              cultural_guidelines: gen?.cultural_guidelines || '',
              local_fashion_stores: gen?.local_fashion_stores || [],
              missing_items: gen?.missing_items || [],
              weather_context: gen?.weather_context || null,
            });
            suitcaseStore.updateActiveSuitcase(
              approvedRes?.suitcase || {
                ...gen,
                destinations: nextDest,
                purpose: nextPurpose,
                departure_time: `${safeDep}T09:00:00Z`,
                return_time: `${safeRet}T20:00:00Z`,
                preferred_style: nextStyle,
                notes: nextNotes,
                packing_list: normalizedList,
                is_active: true,
              }
            );
            setDeletedCategories(new Set());
            Alert.alert(
              t('suitcase.title', { defaultValue: 'Suitcase' }),
              t('suitcase.activeRefined', { defaultValue: 'Suitcase outfits & packing list updated!' })
            );
          } catch {
            Alert.alert(
              t('suitcase.errorTitle', { defaultValue: 'Error' }),
              t('suitcase.activeRefineError', { defaultValue: 'Failed to update outfits.' })
            );
          } finally {
            setPackingLoading(false);
          }
        }
      }
    } catch {
      suitcaseStore.setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: t('suitcase.chatError', {
            defaultValue: 'Sorry, I had trouble parsing that. Please try typing again!',
          }),
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  // Multi-select Archive Deletion
  const handleToggleSelectArchive = (id: string) => {
    setSelectedArchives((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleDeleteSelectedArchives = async () => {
    if (selectedArchives.length === 0) return;
    setDeletingAction(true);
    try {
      await api.deleteSuitcaseArchives(selectedArchives);
      setSelectedArchives([]);
      setIsSelectionMode(false);
      await suitcaseStore.refreshArchives();
      Alert.alert(
        t('suitcase.tabArchive', { defaultValue: 'Archive' }),
        t('suitcase.archivesDeleted', { defaultValue: 'Archives deleted successfully.' })
      );
    } catch {
      Alert.alert(
        t('suitcase.errorTitle', { defaultValue: 'Error' }),
        t('suitcase.archiveDeleteError', { defaultValue: 'Failed to delete archives.' })
      );
    } finally {
      setDeletingAction(false);
    }
  };

  const currentChecklist = useMemo(() => {
    if (viewState === 'reviewing') return packingData?.packing_list || [];
    if (viewState === 'active') return activeSuitcase?.packing_list || [];
    return [];
  }, [viewState, packingData, activeSuitcase]);

  const alreadyPackedIds = useMemo(
    () => new Set(currentChecklist.filter(Boolean).map((p) => String(p.id))),
    [currentChecklist]
  );

  const countdownText = useMemo(
    () =>
      computeCountdownText(
        activeSuitcase?.departure_time,
        activeSuitcase?.return_time,
        t
      ),
    [activeSuitcase, t]
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 72 : 0}
      >
        <ScrollView
          ref={scrollViewRef}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
        >
          {/* Hero Banner */}
          <PageHeroBanner image={require('@mobile/assets/img/inner6.webp')} minHeight={150}>
            <View style={styles.bannerHeader}>
              <View style={{ flexDirection: isRtl ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text
                  style={[styles.bannerTitle, { flex: 1, textAlign: isRtl ? 'right' : 'left' }]}
                  numberOfLines={1}
                >
                  {t('suitcase.headerTitle', { defaultValue: "DressApp's Suitcase" })}
                </Text>
                <LanguagePicker variant="hero" testIdSuffix="suitcase" />
              </View>
              <Text
                style={[styles.bannerSubtitle, { textAlign: isRtl ? 'right' : 'left' }]}
                numberOfLines={2}
              >
                {t('suitcase.subtitleText', {
                  defaultValue: 'Traveling AI modular planner and safety advisor.',
                })}
              </Text>
            </View>
          </PageHeroBanner>

          <View style={styles.container}>
            {/* Top Back + Action Header Row */}
            <View style={[styles.topActionRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
              <TouchableOpacity
                onPress={() => navigation.goBack()}
                style={[styles.backBtn, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}
              accessibilityRole="button" >
                {isRtl ? (
                  <Lucide.ArrowRight size={17} color={colors.foreground} />
                ) : (
                  <Lucide.ArrowLeft size={17} color={colors.foreground} />
                )}
                <Text style={[styles.backText, { color: colors.foreground }]}>
                  {t('common.back', { defaultValue: 'Back' })}
                </Text>
              </TouchableOpacity>

              {activeTab === 'suitcase' && viewState !== 'gathering' && (
                <TouchableOpacity
                  onPress={handleUnpackOrReset}
                  disabled={deletingAction}
                  style={styles.destructiveBtn}
                accessibilityRole="button" >
                  <Lucide.Trash2 size={14} color="#FFF" />
                  <Text style={styles.destructiveBtnText}>
                    {viewState === 'active'
                      ? t('suitcase.unpackSuitcase', { defaultValue: 'Unpack Suitcase' })
                      : t('suitcase.resetTrip', { defaultValue: 'Reset' })}
                  </Text>
                </TouchableOpacity>
              )}

              {activeTab === 'archive' && archives.length > 0 && (
                <View style={[styles.archiveActionBtns, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                  <TouchableOpacity
                    onPress={() => {
                      setIsSelectionMode((prev) => !prev);
                      setSelectedArchives([]);
                    }}
                    style={[
                      styles.outlineChipBtn,
                      { borderColor: colors.border, backgroundColor: colors.card },
                    ]}
                  accessibilityRole="button" >
                    <Text style={[styles.outlineChipBtnText, { color: colors.foreground }]}>
                      {isSelectionMode
                        ? t('common.cancel', { defaultValue: 'Cancel' })
                        : t('common.select', { defaultValue: 'Select' })}
                    </Text>
                  </TouchableOpacity>
                  {isSelectionMode && selectedArchives.length > 0 && (
                    <TouchableOpacity
                      onPress={handleDeleteSelectedArchives}
                      disabled={deletingAction}
                      style={styles.destructiveBtn}
                    accessibilityRole="button" >
                      <Lucide.Trash2 size={14} color="#FFF" />
                      <Text style={styles.destructiveBtnText}>
                        {t('common.delete', { defaultValue: 'Delete' })} ({selectedArchives.length})
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>

            {/* Top Segmented Tabs */}
            <View
              style={[
                styles.tabsBar,
                { backgroundColor: colors.card, borderColor: colors.border, flexDirection: isRtl ? 'row-reverse' : 'row' },
              ]}
            >
              <TouchableOpacity
                onPress={() => {
                  setActiveTab('suitcase');
                  setIsSelectionMode(false);
                  setSelectedArchives([]);
                }}
                style={[
                  styles.tabPill,
                  activeTab === 'suitcase' && { backgroundColor: colors.primary },
                ]}
              accessibilityRole="button" >
                <Text
                  style={[
                    styles.tabPillText,
                    { color: activeTab === 'suitcase' ? '#FFF' : colors.foreground },
                  ]}
                >
                  {t('suitcase.tabTrip', { defaultValue: 'Active Trip' })}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setActiveTab('archive')}
                style={[
                  styles.tabPill,
                  activeTab === 'archive' && { backgroundColor: colors.primary },
                ]}
              accessibilityRole="button" >
                <Text
                  style={[
                    styles.tabPillText,
                    { color: activeTab === 'archive' ? '#FFF' : colors.foreground },
                  ]}
                >
                  {t('suitcase.tabArchive', { defaultValue: 'Traveling Archive' })}
                  {archives.length > 0 ? ` (${archives.length})` : ''}
                </Text>
              </TouchableOpacity>
            </View>

            {loading && !suitcaseState.initialized ? (
              <View style={styles.centerLoader}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.loaderText, { color: colors.mutedFg }]}>
                  {t('suitcase.loadingSuitcase', { defaultValue: 'Loading your suitcase...' })}
                </Text>
              </View>
            ) : activeTab === 'suitcase' ? (
              <View style={{ gap: 16 }}>
                {/* ─── STATE 1: GATHERING FORM ─── */}
                {viewState === 'gathering' && (
                  <View
                    style={[
                      styles.card,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.cardTitle, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                      {t('suitcase.planNewTrip', { defaultValue: 'Plan a New Trip' })}
                    </Text>
                    <Text style={[styles.cardSub, { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' }]}>
                      {t('suitcase.planNewTripDesc', {
                        defaultValue: 'Enter your trip details to build a custom packing list from your closet.',
                      })}
                    </Text>

                    {/* Destinations */}
                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                        {t('suitcase.destinationsLabel', { defaultValue: 'Destinations *' })}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.secondary,
                            borderColor: colors.border,
                            color: colors.foreground,
                            textAlign: isRtl ? 'right' : 'left',
                          },
                        ]}
                        placeholder={t('suitcase.destinationsPlaceholder', {
                          defaultValue: 'e.g. Rome, Vatican City, Tehran',
                        })}
                        placeholderTextColor={colors.mutedFg}
                        value={destinations}
                        onChangeText={setDestinations}
                      accessibilityLabel={t('suitcase.destinationsPlaceholder', {
                          defaultValue: 'e.g. Rome, Vatican City, Tehran',
                        })} />
                    </View>

                    {/* Purpose */}
                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                        {t('suitcase.purposeLabel', { defaultValue: 'Purpose *' })}
                      </Text>
                      <View style={[styles.purposeWrap, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                        {PURPOSE_OPTIONS.map((pOpt) => {
                          const active = purpose === pOpt;
                          return (
                            <TouchableOpacity
                              key={pOpt}
                              onPress={() => setPurpose(pOpt)}
                              style={[
                                styles.purposeChip,
                                {
                                  backgroundColor: active ? colors.primary : colors.secondary,
                                  borderColor: active ? colors.primary : colors.border,
                                  flexDirection: isRtl ? 'row-reverse' : 'row',
                                },
                              ]}
                            accessibilityRole="button" >
                              {renderPurposeIcon(pOpt, active ? '#FFF' : colors.primary)}
                              <Text
                                style={[
                                  styles.purposeChipText,
                                  { color: active ? '#FFF' : colors.foreground },
                                ]}
                              >
                                {t(`suitcase.purpose_${pOpt}`, { defaultValue: pOpt })}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>

                    {/* Departure & Return Dates + Quick Duration Helpers */}
                    <View style={[styles.datesRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                      <View style={[styles.fieldGroup, { flex: 1 }]}>
                        <Text style={[styles.fieldLabel, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                          {t('suitcase.departureTimeLabel', { defaultValue: 'Departure Date *' })}
                        </Text>
                        <TextInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.secondary,
                              borderColor: colors.border,
                              color: colors.foreground,
                              textAlign: isRtl ? 'right' : 'left',
                            },
                          ]}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={colors.mutedFg}
                          value={departureTime}
                          onChangeText={setDepartureTime}
                          keyboardType="numbers-and-punctuation"
                          maxLength={10}
                        accessibilityLabel="YYYY-MM-DD" />
                      </View>
                      <View style={[styles.fieldGroup, { flex: 1 }]}>
                        <Text style={[styles.fieldLabel, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                          {t('suitcase.returnTimeLabel', { defaultValue: 'Return Date *' })}
                        </Text>
                        <TextInput
                          style={[
                            styles.input,
                            {
                              backgroundColor: colors.secondary,
                              borderColor: colors.border,
                              color: colors.foreground,
                              textAlign: isRtl ? 'right' : 'left',
                            },
                          ]}
                          placeholder="YYYY-MM-DD"
                          placeholderTextColor={colors.mutedFg}
                          value={returnTime}
                          onChangeText={setReturnTime}
                          keyboardType="numbers-and-punctuation"
                          maxLength={10}
                        accessibilityLabel="YYYY-MM-DD" />
                      </View>
                    </View>

                    {/* Quick Duration Chips */}
                    <View style={[styles.quickDurRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                      {QUICK_DURATIONS.map((d) => {
                        const active = selectedDaysCount === d;
                        return (
                          <TouchableOpacity
                            key={d}
                            onPress={() => handleSelectQuickDuration(d)}
                            style={[
                              styles.quickDurChip,
                              {
                                backgroundColor: active ? `${colors.primary}20` : colors.secondary,
                                borderColor: active ? colors.primary : colors.border,
                              },
                            ]}
                          accessibilityRole="button" >
                            <Text
                              style={[
                                styles.quickDurText,
                                { color: active ? colors.primary : colors.mutedFg },
                              ]}
                            >
                              {t('suitcase.durationDays', { count: d, defaultValue: `${d}d` })}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {/* Preferred Style */}
                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                        {t('suitcase.preferredStyleLabel', { defaultValue: 'Preferred Style' })}
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.secondary,
                            borderColor: colors.border,
                            color: colors.foreground,
                            textAlign: isRtl ? 'right' : 'left',
                          },
                        ]}
                        placeholder={t('suitcase.stylePlaceholder', {
                          defaultValue: 'e.g. casual modesty, smart-casual, chic',
                        })}
                        placeholderTextColor={colors.mutedFg}
                        value={preferredStyle}
                        onChangeText={setPreferredStyle}
                      accessibilityLabel={t('suitcase.stylePlaceholder', {
                          defaultValue: 'e.g. casual modesty, smart-casual, chic',
                        })} />
                    </View>

                    {/* Trip Notes & Activity Guidelines */}
                    <View style={styles.fieldGroup}>
                      <Text style={[styles.fieldLabel, { color: colors.foreground, textAlign: isRtl ? 'right' : 'left' }]}>
                        {t('suitcase.tripNotesLabel', {
                          defaultValue: 'Trip Notes & Activity Guidelines',
                        })}
                      </Text>
                      <TextInput
                        style={[
                          styles.textArea,
                          {
                            backgroundColor: colors.secondary,
                            borderColor: colors.border,
                            color: colors.foreground,
                            textAlign: isRtl ? 'right' : 'left',
                          },
                        ]}
                        placeholder={t('suitcase.notesPlaceholder', {
                          defaultValue:
                            'e.g. attending gala on day 2, beach activities, mosque visit planned',
                        })}
                        placeholderTextColor={colors.mutedFg}
                        value={notes}
                        onChangeText={setNotes}
                        multiline
                        numberOfLines={3}
                      accessibilityLabel={t('suitcase.notesPlaceholder', {
                          defaultValue:
                            'e.g. attending gala on day 2, beach activities, mosque visit planned',
                        })} />
                    </View>

                    {/* Pack Suitcase CTA */}
                    <TouchableOpacity
                      onPress={() => handlePack()}
                      disabled={packingLoading}
                      activeOpacity={0.85}
                      style={[
                        styles.primaryCta,
                        { backgroundColor: colors.primary, opacity: packingLoading ? 0.7 : 1 },
                      ]}
                    accessibilityRole="button" >
                      {packingLoading ? (
                        <View style={styles.ctaInner}>
                          <ActivityIndicator size="small" color="#FFF" />
                          <Text style={styles.primaryCtaText}>
                            {t('suitcase.packButtonLoading', {
                              defaultValue: 'Generative packing model curating wardrobe...',
                            })}
                          </Text>
                        </View>
                      ) : (
                        <View style={styles.ctaInner}>
                          <Lucide.Sparkles size={18} color="#FFF" />
                          <Text style={styles.primaryCtaText}>
                            {t('suitcase.packButton', { defaultValue: 'Pack Suitcase' })}
                          </Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  </View>
                )}

                {/* ─── STATE 2: REVIEWING PACKING PROPOSAL ─── */}
                {viewState === 'reviewing' && packingData && (
                  <View style={{ gap: 14 }}>
                    <ModestySafetyBanner
                      culturalGuidelines={packingData.cultural_guidelines}
                      dangerZonesInfo={packingData.danger_zones_info}
                      missingNotes={packingData.missing_notes}
                    />

                    <OutfitsAccordionSection
                      outfits={packingData.outfits || []}
                      closetItems={closetItems}
                      isReviewing
                      onSelectOutfit={setFullscreenOutfit}
                      onOpen3D={setTryOn3DOutfit}
                    />

                    <ChecklistAccordionSection
                      packingList={packingData.packing_list || []}
                      closetItems={closetItems}
                      isReviewing
                      alreadyPackedIds={alreadyPackedIds}
                      deletedCategories={deletedCategories}
                      onToggleItem={handleToggleChecklistItem}
                      onDeleteItem={handleDeleteChecklistItem}
                      onSwapItem={openSwapForChecklistItem}
                      onOpenAddFromCloset={(cat) => {
                        setDialogFilterCategory(cat);
                        setClosetDialogOpen(true);
                      }}
                      onQuickAddClosetItem={handleAddFromCloset}
                      onNavigateToItem={navigateToItemDetail}
                    />

                    <LocalAdvisorAccordionSection stores={packingData.local_fashion_stores} />

                    <MissingItemsAccordionSection data={packingData} />

                    {/* Approve + Refine Action Buttons */}
                    <View style={[styles.reviewActionsRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                      <TouchableOpacity
                        onPress={handleApprove}
                        disabled={refining || packingLoading}
                        style={[styles.primaryCta, { backgroundColor: colors.primary, flex: 1 }]}
                      accessibilityRole="button" >
                        <Text style={styles.primaryCtaText}>
                          {t('suitcase.approveButton', { defaultValue: 'Approve' })}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={handleRefineClick}
                        disabled={refining || packingLoading}
                        style={[
                          styles.secondaryCta,
                          { borderColor: colors.border, backgroundColor: colors.card, flex: 1 },
                        ]}
                      accessibilityRole="button" >
                        <Lucide.Sparkles size={16} color={colors.primary} />
                        <Text style={[styles.secondaryCtaText, { color: colors.foreground }]}>
                          {refining
                            ? t('suitcase.refining', { defaultValue: 'Refining...' })
                            : t('suitcase.refineButton', { defaultValue: 'Refine' })}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {/* ─── STATE 3: ACTIVE TRIP WORKSPACE ─── */}
                {viewState === 'active' && activeSuitcase && (
                  <View style={{ gap: 14 }}>
                    {/* KPI Summary Cards */}
                    <View style={{ gap: 10 }}>
                      <View
                        style={[
                          styles.kpiCard,
                          { backgroundColor: colors.card, borderColor: colors.border, flexDirection: isRtl ? 'row-reverse' : 'row' },
                        ]}
                      >
                        <View style={[styles.kpiIcon, { backgroundColor: `${colors.accent}18` }]}>
                          <Lucide.MapPin size={20} color={colors.accent} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.kpiLabel, { color: colors.mutedFg }]}>
                            {t('suitcase.destinationsCard', { defaultValue: 'Destinations' })}
                          </Text>
                          <Text style={[styles.kpiVal, { color: colors.foreground }]} numberOfLines={1}>
                            {activeSuitcase.destinations}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => setShowSimModal(true)}
                          style={[styles.gpsTriggerChip, { borderColor: colors.primary }]}
                        accessibilityRole="button" >
                          <Lucide.Navigation size={13} color={colors.primary} />
                          <Text style={[styles.gpsTriggerText, { color: colors.primary }]}>
                            {t('suitcase.gpsSimulatorTrigger', { defaultValue: 'Simulate GPS Location' })}
                          </Text>
                        </TouchableOpacity>
                      </View>

                      <View style={[styles.kpiSplitRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                        <View
                          style={[
                            styles.kpiCard,
                            { backgroundColor: colors.card, borderColor: colors.border, flex: 1, flexDirection: isRtl ? 'row-reverse' : 'row' },
                          ]}
                        >
                          <View style={[styles.kpiIcon, { backgroundColor: 'rgba(245, 158, 11, 0.14)' }]}>
                            <Lucide.Calendar size={18} color="#F59E0B" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.kpiLabel, { color: colors.mutedFg }]}>
                              {t('suitcase.statusCard', { defaultValue: 'Status' })}
                            </Text>
                            <Text style={[styles.kpiValSmall, { color: colors.foreground }]} numberOfLines={2}>
                              {countdownText}
                            </Text>
                          </View>
                        </View>

                        <View
                          style={[
                            styles.kpiCard,
                            { backgroundColor: colors.card, borderColor: colors.border, flex: 1, flexDirection: isRtl ? 'row-reverse' : 'row' },
                          ]}
                        >
                          <View style={[styles.kpiIcon, { backgroundColor: 'rgba(16, 185, 129, 0.14)' }]}>
                            <Lucide.Briefcase size={18} color="#10B981" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.kpiLabel, { color: colors.mutedFg }]}>
                              {t('suitcase.stylePurposeCard', { defaultValue: 'Style & Purpose' })}
                            </Text>
                            <Text style={[styles.kpiValSmall, { color: colors.foreground }]} numberOfLines={2}>
                              {t(`suitcase.purpose_${activeSuitcase.purpose}`, {
                                defaultValue: activeSuitcase.purpose || '',
                              })}
                              {activeSuitcase.preferred_style ? ` · ${activeSuitcase.preferred_style}` : ''}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </View>

                    <ModestySafetyBanner
                      culturalGuidelines={activeSuitcase.cultural_guidelines}
                      dangerZonesInfo={activeSuitcase.danger_zones_info}
                      missingNotes={activeSuitcase.missing_notes}
                    />

                    <OutfitsAccordionSection
                      outfits={activeSuitcase.outfits || []}
                      closetItems={closetItems}
                      isReviewing={false}
                      onSelectOutfit={setFullscreenOutfit}
                      onOpen3D={setTryOn3DOutfit}
                    />

                    <ChecklistAccordionSection
                      packingList={activeSuitcase.packing_list || []}
                      closetItems={closetItems}
                      isReviewing={false}
                      alreadyPackedIds={alreadyPackedIds}
                      deletedCategories={deletedCategories}
                      onToggleItem={handleToggleChecklistItem}
                      onDeleteItem={handleDeleteChecklistItem}
                      onSwapItem={openSwapForChecklistItem}
                      onOpenAddFromCloset={(cat) => {
                        setDialogFilterCategory(cat);
                        setClosetDialogOpen(true);
                      }}
                      onQuickAddClosetItem={handleAddFromCloset}
                      onAddPurchase={navigateToAddPurchase}
                      onNavigateToItem={navigateToItemDetail}
                    />

                    <LocalAdvisorAccordionSection stores={activeSuitcase.local_fashion_stores} />

                    <MissingItemsAccordionSection data={activeSuitcase} />
                  </View>
                )}

                {/* ─── SUITCASE ASSISTANT CHAT (Always visible on Active Trip tab) ─── */}
                <View
                  style={[
                    styles.card,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <View style={[styles.chatHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <Lucide.Sparkles size={18} color={colors.primary} />
                    <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                      {t('suitcase.chatHeader', { defaultValue: 'Suitcase Assistant Chat' })}
                    </Text>
                  </View>
                  <Text style={[styles.cardSub, { color: colors.mutedFg, textAlign: isRtl ? 'right' : 'left' }]}>
                    {t('suitcase.chatDesc', {
                      defaultValue: "Tell me updates about your trip and I'll adjust the fields.",
                    })}
                  </Text>

                  <View style={styles.chatMessagesWrap}>
                    {messages.map((msg, idx) => {
                      const isUser = msg.role === 'user';
                      return (
                        <View
                          key={idx}
                          style={[
                            styles.chatBubble,
                            isUser
                              ? [styles.chatBubbleUser, { backgroundColor: colors.primary }]
                              : [styles.chatBubbleBot, { backgroundColor: colors.secondary, borderColor: colors.border }],
                          ]}
                        >
                          <Text
                            style={[
                              styles.chatBubbleText,
                              {
                                color: isUser ? '#FFF' : colors.foreground,
                                textAlign: isRtl ? 'right' : 'left',
                              },
                            ]}
                          >
                            {msg.text || msg.content}
                          </Text>
                        </View>
                      );
                    })}
                    {(chatLoading || refining) && (
                      <View
                        style={[
                          styles.chatBubble,
                          styles.chatBubbleBot,
                          { backgroundColor: colors.secondary, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.ctaInner}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <Text style={[styles.chatBubbleText, { color: colors.mutedFg }]}>
                            {refining
                              ? t('suitcase.refining', { defaultValue: 'Refining...' })
                              : t('suitcase.chatLoading', {
                                  defaultValue: 'Parsing travel requirements...',
                                })}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>

                  <View style={[styles.chatComposerRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                    <TextInput
                      ref={chatInputRef}
                      style={[
                        styles.chatInput,
                        {
                          backgroundColor: colors.secondary,
                          borderColor: colors.border,
                          color: colors.foreground,
                          textAlign: isRtl ? 'right' : 'left',
                        },
                      ]}
                      placeholder={t('suitcase.chatInputPlaceholder', {
                        defaultValue: 'e.g. Change dates to June 20-25',
                      })}
                      placeholderTextColor={colors.mutedFg}
                      value={chatInput}
                      onChangeText={setChatInput}
                      onSubmitEditing={handleSendChat}
                      returnKeyType="send"
                    accessibilityLabel={t('suitcase.chatInputPlaceholder', {
                        defaultValue: 'e.g. Change dates to June 20-25',
                      })} />
                    <TouchableOpacity
                      onPress={handleSendChat}
                      disabled={chatLoading || !chatInput.trim()}
                      style={[
                        styles.chatSendBtn,
                        {
                          backgroundColor: colors.primary,
                          opacity: chatLoading || !chatInput.trim() ? 0.5 : 1,
                        },
                      ]}
                    accessibilityRole="button" accessibilityLabel="Send" >
                      <Lucide.Send size={17} color="#FFF" />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ) : (
              /* ─── TRAVELING ARCHIVE TAB ─── */
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <View style={[styles.chatHeaderRow, { flexDirection: isRtl ? 'row-reverse' : 'row', marginBottom: 8 }]}>
                  <Lucide.Archive size={18} color={colors.primary} />
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>
                    {t('suitcase.tripPackingArchives', { defaultValue: 'Trip Packing Archives' })}
                  </Text>
                </View>

                {archiveLoading && archives.length === 0 ? (
                  <ActivityIndicator size="large" color={colors.primary} style={{ marginVertical: 24 }} />
                ) : archives.length === 0 ? (
                  <Text style={[styles.cardSub, { color: colors.mutedFg, textAlign: 'center', marginVertical: 24 }]}>
                    {t('suitcase.noArchives', {
                      defaultValue: 'No archived travel packing lists found. Start a trip to archive it!',
                    })}
                  </Text>
                ) : (
                  <View style={{ gap: 10 }}>
                    {archives.map((arch) => {
                      const selected = selectedArchives.includes(arch.id);
                      const dep = normalizeDateString(arch.departure_time);
                      const ret = normalizeDateString(arch.return_time);
                      return (
                        <TouchableOpacity
                          key={arch.id}
                          onPress={() => {
                            if (isSelectionMode) {
                              handleToggleSelectArchive(arch.id);
                            } else {
                              setSelectedArchive(arch);
                            }
                          }}
                          activeOpacity={0.78}
                          style={[
                            styles.archiveCard,
                            {
                              backgroundColor: colors.cardOffWhite,
                              borderColor: selected ? colors.primary : colors.border,
                              borderWidth: selected ? 2 : 1,
                              flexDirection: isRtl ? 'row-reverse' : 'row',
                            },
                          ]}
                        accessibilityRole="button" >
                          {isSelectionMode && (
                            <View style={{ marginTop: 2 }}>
                              {selected ? (
                                <Lucide.CheckSquare size={20} color={colors.primary} />
                              ) : (
                                <Lucide.Square size={20} color={colors.mutedFg} />
                              )}
                            </View>
                          )}
                          <View style={{ flex: 1, gap: 4 }}>
                            <View style={[styles.topActionRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
                              <Text style={[styles.archiveTitle, { color: colors.foreground, flex: 1 }]}>
                                {arch.destination || arch.destinations}
                              </Text>
                              <Text style={[styles.archiveBadge, { color: colors.primary }]}>
                                {t(`suitcase.purpose_${arch.purpose}`, {
                                  defaultValue: arch.purpose || '',
                                })}
                              </Text>
                            </View>
                            <Text style={[styles.archiveMeta, { color: colors.mutedFg }]}>
                              {t('suitcase.tripDates', {
                                dep,
                                ret,
                                defaultValue: 'Trip dates: {{dep}} to {{ret}}',
                              })}
                            </Text>
                            <Text style={[styles.archiveNotes, { color: colors.mutedFg }]} numberOfLines={1}>
                              {arch.notes ||
                                t('suitcase.archiveNoNotes', { defaultValue: 'No notes.' })}
                            </Text>
                          </View>
                          {!isSelectionMode && (
                            <Lucide.ChevronRight size={18} color={colors.mutedFg} />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <ScrollToTopFloater
        visible={showScrollTop}
        onPress={() => restorationScrollToTop()}
      />

      {/* Modals */}
      <AddFromClosetModal
        visible={closetDialogOpen}
        onClose={() => {
          setClosetDialogOpen(false);
          setSwapTarget(null);
        }}
        closetItems={closetItems}
        alreadyPackedIds={alreadyPackedIds}
        initialCategory={dialogFilterCategory}
        onSelectClosetItem={swapTarget ? handleSwapClosetItem : handleAddFromCloset}
        swapTarget={swapTarget}
      />

      <FullScreenOutfitModal
        visible={Boolean(fullscreenOutfit && !tryOn3DOutfit && !closetDialogOpen)}
        outfit={fullscreenOutfit}
        onClose={() => setFullscreenOutfit(null)}
        closetItems={closetItems}
        onNavigateToItem={navigateToItemDetail}
        onOpen3D={setTryOn3DOutfit}
        onSwapPiece={openSwapForOutfitPiece}
      />

      <SimulateLocationModal
        visible={showSimModal}
        onClose={() => setShowSimModal(false)}
        simLocation={simLocation}
        setSimLocation={setSimLocation}
        simulating={simulating}
        onSimulate={handleSimulateLocation}
      />

      <ArchiveDetailModal
        visible={Boolean(selectedArchive && !tryOn3DOutfit)}
        archive={selectedArchive}
        onClose={() => setSelectedArchive(null)}
        closetItems={closetItems}
        onOpen3D={setTryOn3DOutfit}
      />

      <DressingRoom3DModal
        visible={Boolean(tryOn3DOutfit && tryOn3DData)}
        onClose={() => setTryOn3DOutfit(null)}
        onFallback2D={() => {
          if (tryOn3DOutfit) setFullscreenOutfit(tryOn3DOutfit);
          setTryOn3DOutfit(null);
        }}
        outfit={tryOn3DData?.outfitPayload ?? null}
        outfitItems={tryOn3DData?.outfitItems ?? {}}
        measurements={user?.body_measurements || user?.measurements}
        sex={user?.gender || user?.sex || 'female'}
        skinColor={user?.skin_tone ?? undefined}
        hair={user?.hair}
        shapeParams={user?.avatar_shape_params || {}}
        weather={activeSuitcase?.weather_context || packingData?.weather_context || null}
        occasion={tryOn3DOutfit?.occasion || activeSuitcase?.preferred_style || preferredStyle || 'travel'}
        closetItems={closetItems}
        initialShowAvatar={true}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrollContent: { paddingBottom: 40 },
  bannerHeader: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
    justifyContent: 'flex-end',
    flex: 1,
    gap: 6,
  },
  bannerTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  bannerSubtitle: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 13,
    fontFamily: fonts.body,
    lineHeight: 18,
  },
  container: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 14,
  },
  topActionRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  backBtn: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  backText: {
    fontSize: 14,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  destructiveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  destructiveBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  archiveActionBtns: {
    alignItems: 'center',
    gap: 8,
  },
  outlineChipBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
  },
  outlineChipBtnText: {
    fontSize: 12,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  tabsBar: {
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPillText: {
    fontSize: 13,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  centerLoader: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 12,
  },
  loaderText: {
    fontSize: 13,
    fontFamily: fonts.body,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  cardTitle: {
    fontSize: 16,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  cardSub: {
    fontSize: 12,
    fontFamily: fonts.body,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 44,
    fontSize: 14,
    fontFamily: fonts.body,
  },
  textArea: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 76,
    textAlignVertical: 'top',
    fontSize: 14,
    fontFamily: fonts.body,
  },
  purposeWrap: {
    flexWrap: 'wrap',
    gap: 8,
  },
  purposeChip: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  purposeChipText: {
    fontSize: 12,
    fontFamily: fonts.bodyMedium,
    fontWeight: '600',
  },
  datesRow: {
    gap: 10,
  },
  quickDurRow: {
    gap: 6,
    flexWrap: 'wrap',
  },
  quickDurChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  quickDurText: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  primaryCta: {
    borderRadius: 999,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryCtaText: {
    color: '#FFF',
    fontSize: 14,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  ctaInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryCta: {
    borderRadius: 999,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  secondaryCtaText: {
    fontSize: 14,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  reviewActionsRow: {
    gap: 10,
  },
  kpiCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    alignItems: 'center',
    gap: 10,
  },
  kpiSplitRow: {
    gap: 10,
  },
  kpiIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiLabel: {
    fontSize: 10,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  kpiVal: {
    fontSize: 15,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  kpiValSmall: {
    fontSize: 12,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  gpsTriggerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  gpsTriggerText: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
  },
  chatHeaderRow: {
    alignItems: 'center',
    gap: 8,
  },
  chatMessagesWrap: {
    gap: 8,
    marginVertical: 4,
  },
  chatBubble: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    maxWidth: '88%',
  },
  chatBubbleUser: {
    alignSelf: 'flex-end',
    borderBottomRightRadius: 4,
  },
  chatBubbleBot: {
    alignSelf: 'flex-start',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
  },
  chatBubbleText: {
    fontSize: 13,
    fontFamily: fonts.body,
    lineHeight: 19,
  },
  chatComposerRow: {
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  chatInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 13,
    fontFamily: fonts.body,
  },
  chatSendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  archiveCard: {
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    gap: 10,
  },
  archiveTitle: {
    fontSize: 14,
    fontFamily: fonts.bodyBold,
    fontWeight: '700',
  },
  archiveBadge: {
    fontSize: 11,
    fontFamily: fonts.bodyMedium,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  archiveMeta: {
    fontSize: 12,
    fontFamily: fonts.body,
  },
  archiveNotes: {
    fontSize: 11,
    fontFamily: fonts.body,
  },
});
