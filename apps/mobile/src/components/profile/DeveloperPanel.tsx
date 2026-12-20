/**
 * apps/mobile/src/components/profile/DeveloperPanel.tsx
 *
 * Developer diagnostics, cache purging & API info.
 */

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Lucide from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '@mobile/theme';
import { fonts, fontSizes, spacing, radii } from '@mobile/theme/tokens';
import {
  clearDownloadedPiperVoices,
  getPiperDiagnostics,
  speakOffline,
  stopOfflineSpeech,
  type PiperDiagnostics,
  type PiperProgressEvent,
} from '@mobile/services/piperTts';

const TEST_VOICES: ReadonlyArray<{ id: string; label: string; system?: boolean; sample: string }> = [
  { id: 'en_US-amy-low', label: 'English · Amy', sample: 'Hello! Your DressApp stylist voice is working completely on-device.' },
  { id: 'en_US-ryan-medium', label: 'English · Ryan', sample: 'Hello! Your DressApp stylist voice is working completely on-device.' },
  { id: 'he_IL-hebrew-medium', label: 'עברית', system: true, sample: 'שלום! אני הסטייליסט האישי שלך. בוא נבחר לוק מושלם להיום.' },
  { id: 'ar_JO-kareem-low', label: 'العربية', sample: 'مرحباً! أنا مصمم الأزياء الخاص بك. دعنا نختار إطلالة مثالية لهذا اليوم.' },
  { id: 'es_ES-carl-medium', label: 'Español', sample: '¡Hola! Soy tu estilista personal. Vamos a elegir el look perfecto para hoy.' },
  { id: 'fr_FR-siwis-medium', label: 'Français', sample: "Bonjour ! Je suis votre styliste personnel. Choisissons le look parfait pour aujourd'hui." },
  { id: 'de_DE-thorsten-medium', label: 'Deutsch', sample: 'Hallo! Ich bin Ihr persönlicher Stylist. Lassen Sie uns den perfekten Look für heute auswählen.' },
  { id: 'it_IT-riccardo-medium', label: 'Italiano', sample: 'Ciao! Sono il tuo stilista personale. Scegliamo il look perfetto per oggi.' },
  { id: 'pt_BR-faber-medium', label: 'Português', sample: 'Olá! Sou o seu estilista pessoal. Vamos escolher o visual perfeito para hoje.' },
  { id: 'nl_NL-alex-medium', label: 'Nederlands', sample: 'Hallo! Ik ben je persoonlijke stylist. Laten we de perfecte look voor vandaag kiezen.' },
  { id: 'ru_RU-dmitri-medium', label: 'Русский', sample: 'Здравствуйте! Я ваш личный стилист. Давайте подберём идеальный образ на сегодня.' },
  { id: 'zh_CN-huayan-medium', label: '中文', sample: '你好！我是你的私人造型师。让我们为今天挑选完美的搭配吧。' },
  { id: 'hi_IN-rohan-medium', label: 'हिन्दी', sample: 'नमस्ते! मैं आपका निजी स्टाइलिस्ट हूँ। आइए आज के लिए एकदम सही लुक चुनें।' },
  { id: 'ja_JP-koko-medium', label: '日本語', system: true, sample: 'こんにちは！あなた専属のスタイリストです。今日にぴったりのコーディネートを選びましょう。' },
];

export function DeveloperPanel() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [diag, setDiag] = useState<PiperDiagnostics | null>(null);
  const [selectedTestVoice, setSelectedTestVoice] = useState<string>('en_US-amy-low');
  const [ttsBusy, setTtsBusy] = useState(false);
  const [ttsStatus, setTtsStatus] = useState<string>('');

  const statusFromProgress = (ev: PiperProgressEvent): string => {
    switch (ev.stage) {
      case 'downloading':
        return t('profile.devPiperStageDownloading', {
          percent: Math.round((ev.progress ?? 0) * 100),
        });
      case 'extracting':
        return t('profile.devPiperStageExtracting');
      case 'initializing':
        return t('profile.devPiperStageInitializing');
      case 'generating':
        return t('profile.devPiperStageGenerating');
      default:
        return t('profile.devPiperStageReady');
    }
  };

  const voiceLabel = (v: (typeof TEST_VOICES)[number]): string =>
    v.system ? `${v.label} · ${t('profile.devPiperSystemVoice')}` : v.label;

  const refreshDiagnostics = async () => {
    const info = await getPiperDiagnostics();
    setDiag(info);
  };

  useEffect(() => {
    void refreshDiagnostics();
  }, []);

  const handleTestPiperTts = async () => {
    setTtsBusy(true);
    setTtsStatus(
      t('profile.devPiperPreparing', {
        voice: voiceLabel(TEST_VOICES.find((v) => v.id === selectedTestVoice) ?? TEST_VOICES[0]),
      })
    );
    try {
      const sampleText =
        TEST_VOICES.find((v) => v.id === selectedTestVoice)?.sample ??
        'Hello! Your DressApp stylist voice is working completely on-device.';
      const res = await speakOffline(
        sampleText,
        {
          voiceId: selectedTestVoice,
          onProgress: (ev: PiperProgressEvent) => {
            setTtsStatus(statusFromProgress(ev));
          },
        }
      );
      setTtsStatus(
        t('profile.devPiperDone', {
          download: res.downloadMs,
          init: res.initMs,
          speech: res.synthMs,
        })
      );
      await refreshDiagnostics();
    } catch (err: any) {
      const msg = err?.message || String(err);
      setTtsStatus(t('profile.devPiperFailed', { message: msg }));
      Alert.alert(t('profile.devPiperErrorTitle'), msg);
    } finally {
      setTtsBusy(false);
    }
  };

  const handleStopPiperTts = async () => {
    await stopOfflineSpeech();
    setTtsBusy(false);
    setTtsStatus(t('profile.devPiperStopped'));
  };

  const handleClearPiperVoices = async () => {
    try {
      await clearDownloadedPiperVoices();
      setTtsStatus(t('profile.devPiperCleared'));
      await refreshDiagnostics();
    } catch (err: any) {
      Alert.alert(t('profile.devPiperClearFailedTitle'), err?.message || String(err));
    }
  };

  const handleClearCache = async () => {
    Alert.alert(
      t('profile.clearCache', { defaultValue: 'Purge Local Cache' }),
      t('profile.confirmClearCache', { defaultValue: 'This will reset image cache and local taxonomy lookup cache.' }),
      [
        { text: t('common.cancel', { defaultValue: 'Cancel' }), style: 'cancel' },
        {
          text: t('common.clear', { defaultValue: 'Clear' }),
          style: 'destructive',
          onPress: async () => {
            try {
              const keys = await AsyncStorage.getAllKeys();
              const nonAuthKeys = keys.filter(
                (k) => !k.includes('token') && !k.includes('user')
              );
              await AsyncStorage.multiRemove(nonAuthKeys);
              Alert.alert(t('common.success', { defaultValue: 'Success' }), t('profile.cachePurged', { defaultValue: 'Cache purged.' }));
            } catch (e) {
              Alert.alert(t('common.error', { defaultValue: 'Error' }), t('profile.clearCacheFailed', { defaultValue: 'Failed to clear cache.' }));
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <View style={[styles.card, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <View style={styles.infoRow}>
          <Text style={[styles.infoLabel, { color: colors.mutedFg }]}>
            {t('profile.devEnvironment', { defaultValue: 'Environment' })}:
          </Text>
          <Text style={[styles.infoValue, { color: colors.foreground }]}>
            {t('profile.devProduction', { defaultValue: 'Production (EAS)' })}
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={[styles.infoLabel, { color: colors.mutedFg }]}>
            {t('profile.devAppVersion', { defaultValue: 'App Version' })}:
          </Text>
          <Text style={[styles.infoValue, { color: colors.foreground }]}>1.0.0 (Build 42)</Text>
        </View>
        <View style={styles.infoRow}>
          <Text style={[styles.infoLabel, { color: colors.mutedFg }]}>
            {t('profile.devApiHost', { defaultValue: 'API Host' })}:
          </Text>
          <Text style={[styles.infoValue, { color: colors.foreground }]}>https://dressapp.co</Text>
        </View>

        <TouchableOpacity
          style={[styles.clearBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={handleClearCache}
        accessibilityRole="button" >
          <Lucide.Trash2 size={14} color="#EF4444" />
          <Text style={[styles.clearBtnText, { color: '#EF4444' }]}>
            {t('profile.clearCacheBtn', { defaultValue: 'Purge Local App Cache' })}
          </Text>
        </TouchableOpacity>

        {/* Offline Piper TTS Test Bench */}
        <View style={[styles.piperBox, { borderTopColor: colors.border }]}>
          <View style={styles.infoRow}>
            <Text style={[styles.infoLabel, { color: colors.mutedFg }]}>
              Sherpa-ONNX v1.13.0:
            </Text>
            <Text
              style={[
                styles.infoValue,
                { color: diag?.libraryLoaded ? '#10B981' : '#D97706' },
              ]}
            >
              {diag === null
                ? t('profile.devPiperChecking')
                : diag.libraryLoaded
                  ? t('profile.devPiperLoaded')
                  : t('profile.devPiperNotLoaded')}
            </Text>
          </View>

          <View style={styles.voiceToggleRow}>
            {TEST_VOICES.map((v) => {
              const active = selectedTestVoice === v.id;
              return (
                <TouchableOpacity
                  key={v.id}
                  style={[
                    styles.voiceChip,
                    {
                      backgroundColor: active ? colors.accent : colors.card,
                      borderColor: active ? colors.accent : colors.border,
                    },
                  ]}
                  onPress={() => setSelectedTestVoice(v.id)}
                  disabled={ttsBusy}
                accessibilityRole="button" >
                  <Text
                    style={[
                      styles.voiceChipText,
                      { color: active ? '#FFF' : colors.foreground },
                    ]}
                    numberOfLines={1}
                  >
                    {voiceLabel(v)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {ttsStatus ? (
            <Text style={[styles.ttsStatusText, { color: colors.mutedFg }]}>{ttsStatus}</Text>
          ) : null}

          <View style={styles.piperBtnRow}>
            <TouchableOpacity
              style={[
                styles.piperPrimaryBtn,
                { backgroundColor: colors.accent, opacity: ttsBusy ? 0.75 : 1 },
              ]}
              onPress={handleTestPiperTts}
              disabled={ttsBusy}
            accessibilityRole="button" >
              {ttsBusy ? (
                <ActivityIndicator size="small" color="#FFF" />
              ) : (
                <Lucide.Volume2 size={14} color="#FFF" />
              )}
              <Text style={styles.piperPrimaryBtnText}>{t('profile.devPiperTest')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.piperSecondaryBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={handleStopPiperTts}
            accessibilityRole="button" >
              <Lucide.Square size={12} color={colors.foreground} />
              <Text style={[styles.piperSecondaryBtnText, { color: colors.foreground }]}>{t('profile.devPiperStop')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.piperSecondaryBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={handleClearPiperVoices}
              disabled={ttsBusy}
            accessibilityRole="button" >
              <Lucide.Trash2 size={12} color="#EF4444" />
              <Text style={[styles.piperSecondaryBtnText, { color: '#EF4444' }]}>{t('profile.devPiperClearVoices')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  card: {
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    gap: spacing.sm,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  infoLabel: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
  },
  infoValue: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    marginTop: spacing.xs,
  },
  clearBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  piperBox: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    gap: spacing.xs + 2,
  },
  voiceToggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  voiceChip: {
    flexGrow: 1,
    minWidth: '47%',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
  },
  voiceChipText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 10.5,
  },
  ttsStatusText: {
    fontFamily: fonts.body,
    fontSize: 11,
  },
  piperBtnRow: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  piperPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radii.md,
  },
  piperPrimaryBtnText: {
    color: '#FFF',
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
  piperSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  piperSecondaryBtnText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSizes.xs,
  },
});
