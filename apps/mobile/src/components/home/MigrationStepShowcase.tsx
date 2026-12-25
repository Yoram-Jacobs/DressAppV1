/**
 * apps/mobile/src/components/home/MigrationStepShowcase.tsx
 *
 * Native mobile parity with apps/web/src/components/MigrationStepShowcase.jsx.
 * Showcases the 3-step AI Wardrobe Migration Agent with auto-advancing preview,
 * live scan counter, duplicate detection highlight, tagged closet preview cards,
 * supported-app chips, and a clean app-picker modal wired into the native
 * ImportWardrobeSection modal (zero duplicated migration logic).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  I18nManager,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';

import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, radii, shadows, spacing } from '@mobile/theme/tokens';
import { PRESET_APPS } from '@mobile/components/profile/ImportWardrobeSection';

const STEP_DURATION_MS = 4800;
const STEP_COUNT = 3;

const SCAN_ITEMS = [
  { key: 'home.migration.step2ItemBlazer', defaultName: 'Navy Blazer' },
  { key: 'home.migration.step2ItemShirt', defaultName: 'White Shirt' },
  null, // Duplicate slot
  { key: 'home.migration.step2ItemJeans', defaultName: 'Denim Jeans' },
] as const;

const CLOSET_PREVIEW_CARDS = [
  {
    typeKey: 'home.migration.closetCard1Type',
    typeDefault: 'Top · Navy',
    nameKey: 'home.migration.closetCard1Name',
    nameDefault: 'Navy Tech Blazer',
    swatch: '#1E3A5F',
  },
  {
    typeKey: 'home.migration.closetCard2Type',
    typeDefault: 'Top · White',
    nameKey: 'home.migration.closetCard2Name',
    nameDefault: 'Organic Cotton Shirt',
    swatch: '#E5E7EB',
  },
  {
    typeKey: 'home.migration.closetCard3Type',
    typeDefault: 'Bottom · Charcoal',
    nameKey: 'home.migration.closetCard3Name',
    nameDefault: 'Straight Denim Jeans',
    swatch: '#374151',
  },
  {
    typeKey: 'home.migration.closetCard4Type',
    typeDefault: 'Top · Black',
    nameKey: 'home.migration.closetCard4Name',
    nameDefault: 'Lime-Tipped Polo',
    swatch: '#111827',
  },
] as const;

export interface MigrationStepShowcaseProps {
  onLaunchMigration: (appName: string) => void;
}

export function MigrationStepShowcase({
  onLaunchMigration,
}: MigrationStepShowcaseProps) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const isFocused = useIsFocused();
  const isRTL = I18nManager.isRTL;
  const rowDir = isRTL ? 'row-reverse' : 'row';
  const textAlign = isRTL ? 'right' : 'left';
  const writingDirection = isRTL ? 'rtl' : 'ltr';
  const ForwardIcon = isRTL ? Lucide.ArrowLeft : Lucide.ArrowRight;

  const [step, setStep] = useState(0);
  const [scanCount, setScanCount] = useState(5);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [appActive, setAppActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );
  const [paused, setPaused] = useState(false);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      setAppActive(state !== 'background' && state !== 'inactive');
    });
    return () => sub.remove();
  }, []);

  // Auto-advance showcase every 4.8s matching web MigrationStepShowcase
  useEffect(() => {
    if (!isFocused || !appActive || paused || pickerVisible) return;
    const id = setInterval(() => {
      setStep((prev) => (prev + 1) % STEP_COUNT);
    }, STEP_DURATION_MS);
    return () => clearInterval(id);
  }, [isFocused, appActive, paused, pickerVisible]);

  // Live scanning counter animation on step 1
  useEffect(() => {
    if (step !== 1 || !isFocused || !appActive) {
      setScanCount(5);
      return;
    }
    setScanCount(5);
    const id = setInterval(() => {
      setScanCount((c) => (c >= 96 ? 12 : c + Math.ceil(Math.random() * 9)));
    }, 350);
    return () => clearInterval(id);
  }, [step, isFocused, appActive]);

  useEffect(() => {
    return () => {
      if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    };
  }, []);

  const handleSelectStep = (idx: number) => {
    setStep(idx);
    setPaused(true);
    if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    pauseTimerRef.current = setTimeout(() => setPaused(false), 9000);
  };

  const handleOpenApp = (appName: string) => {
    setPickerVisible(false);
    onLaunchMigration(appName);
  };

  const steps = useMemo(
    () => [
      {
        num: '01',
        title: t('home.migration.step1Title', {
          defaultValue: 'Connect your old wardrobe app',
        }),
        desc: t('home.migration.step1Desc', {
          defaultValue: 'Pick Whering, Acloset, Stylebook & more.',
        }),
        locked: false,
      },
      {
        num: '02',
        title: t('home.migration.step2Title', {
          defaultValue: 'Watch your closet import live',
        }),
        desc: t('home.migration.step2Desc', {
          defaultValue: 'Every card read, tagged & deduped on screen.',
        }),
        locked: true,
      },
      {
        num: '03',
        title: t('home.migration.step3Title', {
          defaultValue: 'Your closet lands, fully tagged',
        }),
        desc: t('home.migration.step3Desc', {
          defaultValue: 'Category, color, fabric, and season filled in.',
        }),
        locked: false,
      },
    ],
    [t]
  );

  const s = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  return (
    <View style={[s.section, { backgroundColor: colors.card }]} testID="home-migration-section">
      {/* Eyebrow + Pro Badge */}
      <View style={s.headerCenter}>
        <View style={[s.badgesWrap, { flexDirection: rowDir }]}>
          <View style={[s.eyebrowPill, { flexDirection: rowDir }]}>
            <Lucide.Sparkles size={12} color={colors.primary} />
            <Text style={s.eyebrowText} numberOfLines={1}>
              {t('home.migration.eyebrow', {
                defaultValue: 'IMPORT FROM ANOTHER WARDROBE APP',
              })}
            </Text>
          </View>
          <View style={[s.proPill, { flexDirection: rowDir }]}>
            <Lucide.Crown size={12} color="#B45309" />
            <Text style={s.proPillText} numberOfLines={1}>
              {t('home.migration.proBadge', {
                defaultValue: 'PRO & MANAGER EXCLUSIVE',
              })}
            </Text>
          </View>
        </View>

        <Text style={s.heading}>
          {t('home.migration.title', {
            defaultValue: 'Migrate your Wardrobe in Seconds',
          })}
        </Text>
        <Text style={s.subtitle}>
          {t('home.migration.subtitle', {
            defaultValue:
              'Bring your closet over from Whering, Acloset, Stylebook, and more. DressApp skips duplicates, fills in item details, and scans your open app tab live.',
          })}
        </Text>

        {/* Trust Strip */}
        <View style={[s.trustStrip, { flexDirection: rowDir }]}>
          <View style={[s.trustItem, { flexDirection: rowDir }]}>
            <Lucide.ShieldCheck size={14} color={colors.primary} />
            <Text style={s.trustText}>
              {t('home.migration.strip1', { defaultValue: 'Zero duplicate items' })}
            </Text>
          </View>
          <View style={[s.trustItem, { flexDirection: rowDir }]}>
            <Lucide.Wand2 size={14} color={colors.primary} />
            <Text style={s.trustText}>
              {t('home.migration.strip2', { defaultValue: 'Every detail auto-filled' })}
            </Text>
          </View>
          <View style={[s.trustItem, { flexDirection: rowDir }]}>
            <Lucide.Eye size={14} color={colors.primary} />
            <Text style={s.trustText}>
              {t('home.migration.strip3', { defaultValue: '100% visible while it runs' })}
            </Text>
          </View>
        </View>
      </View>

      {/* Showcase Card */}
      <View style={s.showcaseCard}>
        {/* Step selectors */}
        <View style={s.stepsList}>
          {steps.map((item, idx) => {
            const active = idx === step;
            return (
              <TouchableOpacity
                key={item.num}
                style={[
                  s.stepRow,
                  { flexDirection: rowDir },
                  active && s.stepRowActive,
                ]}
                activeOpacity={0.85}
                onPress={() => handleSelectStep(idx)}
                accessibilityRole="button"
              >
                <View style={[s.stepNumCircle, active && s.stepNumCircleActive]}>
                  <Text style={[s.stepNumText, active && s.stepNumTextActive]}>
                    {item.num}
                  </Text>
                </View>
                <View style={s.stepTextCol}>
                  <View style={[s.stepTitleRow, { flexDirection: rowDir }]}>
                    <Text
                      style={[
                        s.stepTitle,
                        { textAlign, writingDirection },
                        active && { color: colors.primary },
                      ]}
                      numberOfLines={2}
                    >
                      {item.title}
                    </Text>
                    {item.locked ? (
                      <View style={[s.lockBadge, { flexDirection: rowDir }]}>
                        <Lucide.Lock size={10} color="#B45309" />
                        <Text style={s.lockBadgeText}>PRO</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={[s.stepDesc, { textAlign, writingDirection }]}>
                    {item.desc}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Preview Stage — locked fixed height so step transitions never shift page vertically */}
        <View style={s.previewBox}>
          <View style={s.previewStageInner}>
          {step === 0 ? (
            <View style={s.stageCenter}>
              <View style={s.modalIconCircle}>
                <Lucide.Sparkles size={22} color={colors.primary} />
              </View>
              <Text style={s.stageTitle}>
                {t('home.migration.modalTitle', {
                  defaultValue: 'Import Your Existing Wardrobe?',
                })}
              </Text>
              <Text style={s.stageDesc}>
                {t('home.migration.modalDesc', {
                  defaultValue:
                    "Already have a digital wardrobe on another app? We can bring your clothes over so you don't have to start from scratch.",
                })}
              </Text>
              <View style={[s.modalBtnRow, { flexDirection: rowDir }]}>
                <View style={s.mockSecondaryBtn}>
                  <Text style={s.mockSecondaryText} numberOfLines={1}>
                    {t('home.migration.modalSkip', { defaultValue: 'No, start fresh' })}
                  </Text>
                </View>
                <TouchableOpacity
                  style={s.mockPrimaryBtn}
                  onPress={() => setPickerVisible(true)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Text style={s.mockPrimaryText} numberOfLines={1}>
                    {t('home.migration.modalGo', {
                      defaultValue: 'Yes, import my wardrobe',
                    })}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {step === 1 ? (
            <View style={{ gap: spacing[2.5] }}>
              <View style={[s.liveHeader, { flexDirection: rowDir }]}>
                <View style={[s.liveDotWrap, { flexDirection: rowDir }]}>
                  <View style={s.liveDot} />
                  <Text style={s.liveStatusText}>
                    {t('home.migration.liveStatus', {
                      defaultValue: 'Store tab: Live',
                    })}
                  </Text>
                </View>
                <View style={s.agentActiveBadge}>
                  <Text style={s.agentActiveText}>
                    {t('home.migration.agentStatus', {
                      defaultValue: 'DressApp Agent Active',
                    })}
                  </Text>
                </View>
              </View>

              <View style={s.browserFrame}>
                <View style={[s.browserBar, { flexDirection: rowDir }]}>
                  <View style={[s.trafficDots, { flexDirection: rowDir }]}>
                    <View style={[s.tDot, { backgroundColor: '#F87171' }]} />
                    <View style={[s.tDot, { backgroundColor: '#FBBF24' }]} />
                    <View style={[s.tDot, { backgroundColor: '#4ADE80' }]} />
                  </View>
                  <Text style={s.browserUrl} numberOfLines={1}>
                    app.whering.co.uk/closet
                  </Text>
                </View>

                <View style={s.browserBody}>
                  <View style={[s.agentWidget, { flexDirection: rowDir }]}>
                    <Lucide.RadioTower size={15} color="#FAD459" />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.agentWidgetTitle, { textAlign }]}>
                        {t('home.migration.agentWidgetTitle', {
                          defaultValue: 'DressApp Agent',
                        })}
                      </Text>
                      <Text style={[s.agentWidgetSub, { textAlign }]}>
                        {t('home.migration.agentWidgetSubtitle', {
                          defaultValue: 'Scanning closet…',
                        })}{' '}
                        {scanCount}{' '}
                        {t('home.migration.cardsFound', {
                          defaultValue: 'cards found',
                        })}
                      </Text>
                    </View>
                  </View>

                  <View style={[s.scanGrid, { flexDirection: rowDir }]}>
                    {SCAN_ITEMS.map((item, idx) => {
                      const isDupe = !item;
                      return (
                        <View
                          key={idx}
                          style={[
                            s.scanCard,
                            isDupe ? s.scanCardDupe : s.scanCardOk,
                          ]}
                        >
                          <View
                            style={[
                              s.scanCheckBadge,
                              { backgroundColor: isDupe ? '#F59E0B' : colors.primary },
                            ]}
                          >
                            {isDupe ? (
                              <Lucide.XCircle size={11} color="#FFFFFF" />
                            ) : (
                              <Lucide.Check size={11} color="#FFFFFF" />
                            )}
                          </View>
                          <View style={s.scanThumbBox}>
                            <Lucide.Shirt
                              size={20}
                              color={isDupe ? '#D97706' : colors.primary}
                            />
                          </View>
                          <Text
                            style={[
                              s.scanLabel,
                              isDupe && s.scanLabelDupe,
                            ]}
                            numberOfLines={1}
                          >
                            {isDupe
                              ? t('home.migration.dupeLabel', {
                                  defaultValue: 'Duplicate (skipped)',
                                })
                              : t(item.key, { defaultValue: item.defaultName })}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>

              <View style={[s.visibilityBanner, { flexDirection: rowDir }]}>
                <Lucide.Eye size={14} color={colors.primary} style={{ marginTop: 2 }} />
                <Text style={[s.visibilityText, { textAlign, writingDirection }]}>
                  {t('home.migration.visibilityNote', {
                    defaultValue:
                      'Your other wardrobe stays visible on screen the whole time, so you can watch every item come across.',
                  })}
                </Text>
              </View>
            </View>
          ) : null}

          {step === 2 ? (
            <View style={{ gap: spacing[2.5] }}>
              <View style={[s.liveHeader, { flexDirection: rowDir }]}>
                <Text style={[s.targetTitle, { textAlign, writingDirection }]}>
                  {t('home.migration.dressappTarget', {
                    defaultValue: 'Your DressApp Closet',
                  })}
                </Text>
                <View style={s.filledBadge}>
                  <Text style={s.filledBadgeText} numberOfLines={1}>
                    {t('home.migration.detailCardsFilled', {
                      defaultValue: '100% Detail Cards Filled',
                    })}
                  </Text>
                </View>
              </View>

              <View style={[s.closetGrid, { flexDirection: rowDir }]}>
                {CLOSET_PREVIEW_CARDS.map((card, idx) => (
                  <View key={idx} style={s.previewGarmentCard}>
                    <View style={s.previewGarmentTop}>
                      <View
                        style={[
                          s.garmentSwatchDot,
                          { backgroundColor: card.swatch },
                        ]}
                      />
                      <Text style={s.privateChip} numberOfLines={1}>
                        {t('home.migration.privateLabel', { defaultValue: 'Private' })}
                      </Text>
                    </View>
                    <Text
                      style={[s.garmentType, { textAlign, writingDirection }]}
                      numberOfLines={1}
                    >
                      {t(card.typeKey, { defaultValue: card.typeDefault })}
                    </Text>
                    <Text
                      style={[s.garmentName, { textAlign, writingDirection }]}
                      numberOfLines={1}
                    >
                      {t(card.nameKey, { defaultValue: card.nameDefault })}
                    </Text>
                    <Text style={[s.garmentWears, { textAlign, writingDirection }]}>
                      {t('home.migration.wearsCount', {
                        count: 0,
                        defaultValue: '0 wears',
                      })}
                    </Text>
                  </View>
                ))}
              </View>

              <View style={[s.summaryNotice, { flexDirection: rowDir }]}>
                <Lucide.CheckCircle2 size={16} color={colors.primary} />
                <Text
                  style={[s.summaryNoticeText, { textAlign, writingDirection }]}
                >
                  {t('home.migration.summaryNotice', {
                    defaultValue:
                      'Zero duplicates imported. All item attributes auto-populated.',
                  })}
                </Text>
                <TouchableOpacity
                  onPress={() => setPickerVisible(true)}
                  accessibilityRole="button"
                >
                  <Text style={s.tryLiveLink}>
                    {t('home.migration.testRun', { defaultValue: 'Try Live Import' })}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* Step Dots */}
          </View>
          <View style={[s.stepDotsRow, { flexDirection: rowDir }]}>
            {steps.map((it, idx) => (
              <TouchableOpacity
                key={it.num}
                style={[s.stepDot, idx === step && s.stepDotActive]}
                onPress={() => handleSelectStep(idx)}
                accessibilityRole="button"
              />
            ))}
          </View>
        </View>

        {/* Supported Apps Chips — tap any chip to launch that app directly */}
        <View style={[s.supportsRow, { flexDirection: rowDir }]}>
          <Text style={s.supportsLabel}>
            {t('home.migration.supportsApps', { defaultValue: 'Imports From:' })}
          </Text>
          {PRESET_APPS.map((app) => (
            <TouchableOpacity
              key={app.name}
              style={[s.appChip, { flexDirection: rowDir }]}
              activeOpacity={0.8}
              onPress={() => handleOpenApp(app.name)}
              accessibilityRole="button"
            >
              <Text style={s.appChipIcon}>{app.icon}</Text>
              <Text style={s.appChipText}>{app.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Primary Action CTA */}
      <TouchableOpacity
        testID="home-migrate-wardrobe-closet-cta"
        style={[s.primaryCta, { flexDirection: rowDir }]}
        activeOpacity={0.85}
        onPress={() => setPickerVisible(true)}
        accessibilityRole="button"
      >
        <Lucide.Sparkles size={16} color="#FFFFFF" />
        <Text style={s.primaryCtaText}>
          {t('home.closet.cta', { defaultValue: 'Migrate your Wardrobe' })}
        </Text>
        <ForwardIcon size={16} color="#FFFFFF" />
      </TouchableOpacity>

      {/* App Picker Sheet (mirrors web OnboardingMigrationModal) */}
      <Modal
        visible={pickerVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerVisible(false)}
      >
        <Pressable
          style={s.sheetBackdrop}
          onPress={() => setPickerVisible(false)}
        >
          <Pressable
            style={s.sheetContainer}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={s.sheetHandle} />
            <View style={[s.sheetHeader, { flexDirection: rowDir }]}>
              <View style={{ flex: 1 }}>
                <Text style={[s.sheetTitle, { textAlign, writingDirection }]}>
                  {t('profile.importWardrobeTitle', {
                    defaultValue: 'Import Wardrobe From Other Apps',
                  })}
                </Text>
                <Text style={[s.sheetSub, { textAlign, writingDirection }]}>
                  {t('home.migration.step1Desc', {
                    defaultValue: 'Pick Whering, Acloset, Stylebook & more.',
                  })}
                </Text>
              </View>
              <TouchableOpacity
                style={s.sheetCloseBtn}
                onPress={() => setPickerVisible(false)}
                accessibilityRole="button"
              >
                <Lucide.X size={18} color={colors.foreground} />
              </TouchableOpacity>
            </View>

            <View style={{ gap: spacing[2] }}>
              {PRESET_APPS.map((app) => (
                <TouchableOpacity
                  key={app.name}
                  style={[s.sheetAppRow, { flexDirection: rowDir }]}
                  activeOpacity={0.82}
                  onPress={() => handleOpenApp(app.name)}
                  accessibilityRole="button"
                >
                  <Text style={s.sheetAppIcon}>{app.icon}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.sheetAppName, { textAlign }]}>{app.name}</Text>
                    <Text style={[s.sheetAppDomain, { textAlign }]}>{app.domain}</Text>
                  </View>
                  <ForwardIcon size={16} color={colors.primary} />
                </TouchableOpacity>
              ))}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function createStyles(
  colors: ReturnType<typeof useTheme>['colors'],
  isDark: boolean
) {
  return StyleSheet.create({
    section: {
      paddingHorizontal: spacing[4],
      paddingVertical: spacing[7],
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    headerCenter: {
      alignItems: 'center',
      marginBottom: spacing[5],
    },
    badgesWrap: {
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: spacing[2],
      marginBottom: spacing[3],
    },
    eyebrowPill: {
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primaryShadow,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.full,
      paddingHorizontal: spacing[3],
      paddingVertical: 5,
    },
    eyebrowText: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      letterSpacing: 1.1,
      textTransform: 'uppercase',
      color: colors.primary,
    },
    proPill: {
      alignItems: 'center',
      gap: 5,
      backgroundColor: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FEF3C7',
      borderColor: isDark ? 'rgba(245, 158, 11, 0.4)' : '#FCD34D',
      borderWidth: 1,
      borderRadius: radii.full,
      paddingHorizontal: spacing[3],
      paddingVertical: 5,
    },
    proPillText: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      letterSpacing: 1.0,
      textTransform: 'uppercase',
      color: isDark ? '#FCD34D' : '#92400E',
    },
    heading: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes['2xl'] - 2,
      color: colors.foreground,
      textAlign: 'center',
      marginBottom: spacing[2],
    },
    subtitle: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs + 1,
      lineHeight: (fontSizes.xs + 1) * 1.5,
      color: colors.mutedFg,
      textAlign: 'center',
      marginBottom: spacing[3],
      maxWidth: 420,
    },
    trustStrip: {
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: spacing[3],
    },
    trustItem: {
      alignItems: 'center',
      gap: 5,
    },
    trustText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.foreground,
    },

    showcaseCard: {
      backgroundColor: colors.sand,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii['2xl'],
      padding: spacing[4],
      marginBottom: spacing[4],
      ...shadows.md,
    },
    stepsList: {
      gap: spacing[2],
      marginBottom: spacing[3.5],
    },
    stepRow: {
      alignItems: 'flex-start',
      gap: spacing[2.5],
      padding: spacing[2.5],
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    stepRowActive: {
      backgroundColor: colors.card,
      borderColor: colors.primary,
      ...shadows.sm,
    },
    stepNumCircle: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepNumCircleActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    stepNumText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.mutedFg,
    },
    stepNumTextActive: {
      color: '#FFFFFF',
    },
    stepTextCol: {
      flex: 1,
      gap: 2,
    },
    stepTitleRow: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
    },
    stepTitle: {
      flex: 1,
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: colors.foreground,
    },
    lockBadge: {
      alignItems: 'center',
      gap: 3,
      backgroundColor: '#FEF3C7',
      borderColor: '#FCD34D',
      borderWidth: 1,
      borderRadius: radii.full,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    lockBadgeText: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      color: '#92400E',
    },
    stepDesc: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.mutedFg,
      lineHeight: 15,
    },

    previewBox: {
      backgroundColor: colors.card,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      padding: spacing[3.5],
      height: 440,
      justifyContent: 'space-between',
      overflow: 'hidden',
    },
    previewStageInner: {
      flex: 1,
      justifyContent: 'center',
    },
    stageCenter: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing[3],
      gap: spacing[2.5],
    },
    modalIconCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: colors.primaryShadow,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stageTitle: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.md,
      color: colors.foreground,
      textAlign: 'center',
    },
    stageDesc: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      lineHeight: 18,
      color: colors.mutedFg,
      textAlign: 'center',
      paddingHorizontal: spacing[2],
    },
    modalBtnRow: {
      width: '100%',
      gap: spacing[2],
      marginTop: spacing[1],
    },
    mockSecondaryBtn: {
      flex: 1,
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 10,
      paddingHorizontal: spacing[2],
      alignItems: 'center',
      justifyContent: 'center',
    },
    mockSecondaryText: {
      fontFamily: fonts.bodySemiBold,
      fontSize: 11,
      color: colors.mutedFg,
    },
    mockPrimaryBtn: {
      flex: 1.3,
      borderRadius: radii.full,
      backgroundColor: colors.primary,
      paddingVertical: 10,
      paddingHorizontal: spacing[2],
      alignItems: 'center',
      justifyContent: 'center',
    },
    mockPrimaryText: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: '#FFFFFF',
    },

    liveHeader: {
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing[2],
      flexWrap: 'wrap',
    },
    liveDotWrap: {
      alignItems: 'center',
      gap: 6,
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: '#22C55E',
    },
    liveStatusText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      letterSpacing: 0.7,
      textTransform: 'uppercase',
      color: colors.foreground,
    },
    agentActiveBadge: {
      backgroundColor: colors.primary,
      borderRadius: radii.full,
      paddingHorizontal: spacing[2.5],
      paddingVertical: 3,
    },
    agentActiveText: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      color: '#FFFFFF',
    },
    browserFrame: {
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      backgroundColor: colors.card,
    },
    browserBar: {
      alignItems: 'center',
      gap: spacing[2],
      paddingHorizontal: spacing[2.5],
      paddingVertical: 7,
      backgroundColor: colors.primaryShadow,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    trafficDots: {
      gap: 4,
    },
    tDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
    },
    browserUrl: {
      flex: 1,
      fontFamily: fonts.bodySemiBold,
      fontSize: 10,
      color: colors.mutedFg,
    },
    browserBody: {
      padding: spacing[2.5],
      gap: spacing[2.5],
    },
    agentWidget: {
      alignItems: 'center',
      gap: spacing[2],
      backgroundColor: '#0F172A',
      borderRadius: radii.full,
      paddingHorizontal: spacing[3],
      paddingVertical: 7,
      alignSelf: 'flex-start',
      maxWidth: '100%',
    },
    agentWidgetTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: '#FFFFFF',
    },
    agentWidgetSub: {
      fontFamily: fonts.body,
      fontSize: 9,
      color: '#CBD5E1',
    },
    scanGrid: {
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: spacing[2],
    },
    scanCard: {
      width: '48%',
      borderRadius: radii.md,
      borderWidth: 1,
      padding: spacing[2],
      position: 'relative',
      alignItems: 'center',
    },
    scanCardOk: {
      borderColor: colors.primary,
      backgroundColor: colors.primaryShadow,
    },
    scanCardDupe: {
      borderColor: '#F59E0B',
      backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
      opacity: 0.78,
    },
    scanCheckBadge: {
      position: 'absolute',
      top: -6,
      right: -6,
      width: 18,
      height: 18,
      borderRadius: 9,
      alignItems: 'center',
      justifyContent: 'center',
    },
    scanThumbBox: {
      width: '100%',
      height: 36,
      borderRadius: radii.sm,
      backgroundColor: colors.card,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 4,
    },
    scanLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.foreground,
    },
    scanLabelDupe: {
      textDecorationLine: 'line-through',
      color: colors.mutedFg,
    },
    visibilityBanner: {
      alignItems: 'flex-start',
      gap: spacing[2],
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
      padding: spacing[2.5],
    },
    visibilityText: {
      flex: 1,
      fontFamily: fonts.bodySemiBold,
      fontSize: 10,
      lineHeight: 15,
      color: colors.mutedFg,
    },

    targetTitle: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.xs + 1,
      color: colors.foreground,
    },
    filledBadge: {
      backgroundColor: colors.primaryShadow,
      borderRadius: radii.full,
      paddingHorizontal: spacing[2.5],
      paddingVertical: 3,
    },
    filledBadgeText: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      color: colors.primary,
    },
    closetGrid: {
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: spacing[2],
    },
    previewGarmentCard: {
      width: '48%',
      backgroundColor: colors.background,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.lg,
      padding: spacing[2.5],
      gap: 2,
    },
    previewGarmentTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    garmentSwatchDot: {
      width: 14,
      height: 14,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: 'rgba(0,0,0,0.12)',
    },
    privateChip: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      color: colors.mutedFg,
      backgroundColor: colors.card,
      borderRadius: radii.full,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    garmentType: {
      fontFamily: fonts.bodyBold,
      fontSize: 9,
      textTransform: 'uppercase',
      color: colors.primary,
    },
    garmentName: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.foreground,
    },
    garmentWears: {
      fontFamily: fonts.body,
      fontSize: 9,
      color: colors.mutedFg,
    },
    summaryNotice: {
      alignItems: 'center',
      gap: spacing[2],
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing[2.5],
      flexWrap: 'wrap',
    },
    summaryNoticeText: {
      flex: 1,
      fontFamily: fonts.bodySemiBold,
      fontSize: 10,
      color: colors.mutedFg,
    },
    tryLiveLink: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.primary,
      textDecorationLine: 'underline',
    },

    stepDotsRow: {
      justifyContent: 'center',
      alignItems: 'center',
      gap: 6,
      marginTop: spacing[3],
    },
    stepDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: colors.border,
    },
    stepDotActive: {
      width: 20,
      backgroundColor: colors.primary,
    },

    supportsRow: {
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing[1.5],
      marginTop: spacing[3.5],
    },
    supportsLabel: {
      fontFamily: fonts.bodyBold,
      fontSize: 11,
      color: colors.foreground,
      marginEnd: 2,
    },
    appChip: {
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.card,
      borderColor: colors.primary,
      borderWidth: 1,
      borderRadius: radii.full,
      paddingHorizontal: spacing[2.5],
      paddingVertical: 4,
    },
    appChipIcon: {
      fontSize: 11,
    },
    appChipText: {
      fontFamily: fonts.bodyBold,
      fontSize: 10,
      color: colors.primary,
    },

    primaryCta: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing[2],
      backgroundColor: colors.primary,
      borderRadius: radii.full,
      paddingVertical: spacing[3.5],
      paddingHorizontal: spacing[5],
      ...shadows.md,
    },
    primaryCtaText: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.sm,
      color: '#FFFFFF',
    },

    sheetBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      justifyContent: 'flex-end',
    },
    sheetContainer: {
      backgroundColor: colors.card,
      borderTopLeftRadius: radii['2xl'],
      borderTopRightRadius: radii['2xl'],
      padding: spacing[5],
      paddingBottom: spacing[8],
      gap: spacing[3],
    },
    sheetHandle: {
      width: 38,
      height: 4,
      borderRadius: 2,
      backgroundColor: colors.border,
      alignSelf: 'center',
      marginBottom: spacing[1],
    },
    sheetHeader: {
      alignItems: 'center',
      gap: spacing[2],
    },
    sheetTitle: {
      fontFamily: fonts.displayBold,
      fontSize: fontSizes.lg,
      color: colors.foreground,
    },
    sheetSub: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      color: colors.mutedFg,
      marginTop: 2,
    },
    sheetCloseBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: colors.secondary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sheetAppRow: {
      alignItems: 'center',
      gap: spacing[3],
      backgroundColor: colors.background,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radii.xl,
      paddingHorizontal: spacing[3.5],
      paddingVertical: spacing[3],
    },
    sheetAppIcon: {
      fontSize: 22,
    },
    sheetAppName: {
      fontFamily: fonts.bodyBold,
      fontSize: fontSizes.sm,
      color: colors.foreground,
    },
    sheetAppDomain: {
      fontFamily: fonts.body,
      fontSize: 11,
      color: colors.mutedFg,
    },
  });
}
