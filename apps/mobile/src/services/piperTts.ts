/**
 * apps/mobile/src/services/piperTts.ts
 *
 * Singleton on-device Piper TTS service powered by @siteed/sherpa-onnx.rn (v1.3.1 / sherpa-onnx v1.13.0).
 * Downloads VITS Piper .tar.bz2 voice archives on demand, extracts them into DocumentDirectory,
 * initializes a persistent OfflineTts singleton, and synthesizes/plays speech 100% offline.
 */

import type * as FileSystemTypes from 'expo-file-system/legacy';
import type {
  SherpaOnnxInterface,
  TtsModelConfig,
  ValidateResult,
} from '@siteed/sherpa-onnx.rn';

const TTS_MODELS_BASE_URL =
  'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/';

export interface PiperVoiceArchiveInfo {
  voiceId: string;
  available: boolean;
  archiveName?: string;
  folderName?: string;
  url?: string;
  approxSizeMb?: number;
  reason?: string;
}

export interface PiperProgressEvent {
  stage: 'downloading' | 'extracting' | 'initializing' | 'generating' | 'ready';
  progress?: number;
  message: string;
}

export interface PiperSpeakResult {
  success: boolean;
  voiceId: string;
  filePath?: string;
  sampleRate: number;
  downloadMs: number;
  initMs: number;
  synthMs: number;
}

export interface PiperDiagnostics {
  nativeAvailable: boolean;
  libraryLoaded: boolean;
  libraryStatus: string;
  activeVoiceId: string | null;
  sampleRate: number;
  cachedFolders: string[];
}

export const PIPER_VOICE_ARCHIVES: Record<
  string,
  { archiveName: string; folderName: string; approxSizeMb: number } | { unavailableReason: string }
> = {
  'en_US-amy-low': {
    archiveName: 'vits-piper-en_US-amy-low.tar.bz2',
    folderName: 'vits-piper-en_US-amy-low',
    approxSizeMb: 18,
  },
  'en_US-ryan-medium': {
    archiveName: 'vits-piper-en_US-ryan-medium.tar.bz2',
    folderName: 'vits-piper-en_US-ryan-medium',
    approxSizeMb: 60,
  },
  'ar_JO-kareem-low': {
    archiveName: 'vits-piper-ar_JO-kareem-low.tar.bz2',
    folderName: 'vits-piper-ar_JO-kareem-low',
    approxSizeMb: 64,
  },
  'es_ES-carl-medium': {
    archiveName: 'vits-piper-es_ES-davefx-medium.tar.bz2',
    folderName: 'vits-piper-es_ES-davefx-medium',
    approxSizeMb: 64,
  },
  'fr_FR-gilles-low': {
    archiveName: 'vits-piper-fr_FR-gilles-low.tar.bz2',
    folderName: 'vits-piper-fr_FR-gilles-low',
    approxSizeMb: 64,
  },
  'fr_FR-siwis-medium': {
    archiveName: 'vits-piper-fr_FR-siwis-medium.tar.bz2',
    folderName: 'vits-piper-fr_FR-siwis-medium',
    approxSizeMb: 64,
  },
  'de_DE-thorsten-medium': {
    archiveName: 'vits-piper-de_DE-thorsten-medium.tar.bz2',
    folderName: 'vits-piper-de_DE-thorsten-medium',
    approxSizeMb: 64,
  },
  'it_IT-riccardo-medium': {
    archiveName: 'vits-piper-it_IT-riccardo-x_low.tar.bz2',
    folderName: 'vits-piper-it_IT-riccardo-x_low',
    approxSizeMb: 25,
  },
  'pt_BR-faber-medium': {
    archiveName: 'vits-piper-pt_BR-faber-medium.tar.bz2',
    folderName: 'vits-piper-pt_BR-faber-medium',
    approxSizeMb: 64,
  },
  'nl_NL-alex-medium': {
    archiveName: 'vits-piper-nl_NL-alex-medium.tar.bz2',
    folderName: 'vits-piper-nl_NL-alex-medium',
    approxSizeMb: 64,
  },
  'ru_RU-dmitri-medium': {
    archiveName: 'vits-piper-ru_RU-dmitri-medium.tar.bz2',
    folderName: 'vits-piper-ru_RU-dmitri-medium',
    approxSizeMb: 64,
  },
  'zh_CN-huayan-medium': {
    archiveName: 'vits-piper-zh_CN-huayan-medium.tar.bz2',
    folderName: 'vits-piper-zh_CN-huayan-medium',
    approxSizeMb: 64,
  },
  'hi_IN-rohan-medium': {
    archiveName: 'vits-piper-hi_IN-rohan-medium.tar.bz2',
    folderName: 'vits-piper-hi_IN-rohan-medium',
    approxSizeMb: 64,
  },
  'he_IL-hebrew-medium': {
    unavailableReason:
      'Hebrew is spoken with the Android system text-to-speech engine (the Hebrew Piper model needs a phonemizer Sherpa-ONNX does not include).',
  },
  'ja_JP-koko-medium': {
    unavailableReason:
      'Japanese is spoken with the Android system text-to-speech engine (no Sherpa-ONNX Piper archive is published for Japanese).',
  },
};

function getSherpaOnnx(): SherpaOnnxInterface | null {
  try {
    if (typeof require !== 'function') return null;
    const mod = require('@siteed/sherpa-onnx.rn');
    return (mod?.default || mod || null) as SherpaOnnxInterface | null;
  } catch {
    return null;
  }
}

function getFileSystem(): typeof FileSystemTypes {
  if (typeof require !== 'function') {
    throw new Error('expo-file-system/legacy is only available in React Native / Expo runtime.');
  }
  return require('expo-file-system/legacy') as typeof FileSystemTypes;
}

export function isPiperNativeAvailable(): boolean {
  const sherpa = getSherpaOnnx();
  return Boolean(sherpa && sherpa.TTS && sherpa.Archive);
}

export function normalizeFsPath(uriOrPath: string): string {
  return String(uriOrPath || '').replace(/^file:\/\//i, '');
}

export function stripMarkdownForSpeech(text: string): string {
  if (!text) return '';
  return String(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/[^\s)]+/gi, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/(\*\*|__|~~|\*)/g, '')
    .replace(/(^|\s)_+|_+(\s|[.,!?]|$)/g, '$1$2')
    .replace(/[>*|~]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolvePiperVoiceArchive(voiceId: string): PiperVoiceArchiveInfo {
  const key = (voiceId || 'en_US-ryan-medium').trim();
  const entry = PIPER_VOICE_ARCHIVES[key];
  if (!entry) {
    return {
      voiceId: key,
      available: false,
      reason: `Voice "${key}" is not mapped to an offline Piper archive.`,
    };
  }
  if ('unavailableReason' in entry) {
    return {
      voiceId: key,
      available: false,
      reason: entry.unavailableReason,
    };
  }
  return {
    voiceId: key,
    available: true,
    archiveName: entry.archiveName,
    folderName: entry.folderName,
    url: `${TTS_MODELS_BASE_URL}${entry.archiveName}`,
    approxSizeMb: entry.approxSizeMb,
  };
}

function getVoicesRootUri(): string {
  const FileSystem = getFileSystem();
  const base = FileSystem.documentDirectory;
  if (!base) {
    throw new Error('FileSystem.documentDirectory is unavailable on this platform.');
  }
  return `${base.endsWith('/') ? base : `${base}/`}piper-voices/`;
}

async function inspectVoiceDirectory(dirUri: string): Promise<{
  modelDirUri: string;
  modelFile: string;
  tokensFile: string;
  dataDir?: string;
} | null> {
  const FileSystem = getFileSystem();
  const info = await FileSystem.getInfoAsync(dirUri);
  if (!info.exists || !info.isDirectory) return null;

  const entries = await FileSystem.readDirectoryAsync(dirUri);
  const onnxFile = entries.find((f) => f.endsWith('.onnx'));
  const hasTokens = entries.includes('tokens.txt');
  const hasEspeak = entries.includes('espeak-ng-data');

  if (onnxFile && hasTokens) {
    return {
      modelDirUri: dirUri.endsWith('/') ? dirUri : `${dirUri}/`,
      modelFile: onnxFile,
      tokensFile: 'tokens.txt',
      dataDir: hasEspeak ? 'espeak-ng-data' : undefined,
    };
  }

  for (const name of entries) {
    const childUri = `${dirUri.endsWith('/') ? dirUri : `${dirUri}/`}${name}/`;
    const childInfo = await FileSystem.getInfoAsync(childUri);
    if (!childInfo.exists || !childInfo.isDirectory) continue;
    const childEntries = await FileSystem.readDirectoryAsync(childUri);
    const nestedOnnx = childEntries.find((f) => f.endsWith('.onnx'));
    if (nestedOnnx && childEntries.includes('tokens.txt')) {
      return {
        modelDirUri: childUri,
        modelFile: nestedOnnx,
        tokensFile: 'tokens.txt',
        dataDir: childEntries.includes('espeak-ng-data') ? 'espeak-ng-data' : undefined,
      };
    }
  }

  return null;
}

export async function ensureVoiceDownloaded(
  voiceId: string,
  onProgress?: (event: PiperProgressEvent) => void
): Promise<{
  modelDir: string;
  modelFile: string;
  tokensFile: string;
  dataDir?: string;
  downloadMs: number;
}> {
  const archive = resolvePiperVoiceArchive(voiceId);
  if (!archive.available || !archive.url || !archive.archiveName || !archive.folderName) {
    throw new Error(archive.reason || `Offline archive unavailable for ${voiceId}.`);
  }

  const sherpa = getSherpaOnnx();
  if (!sherpa || !sherpa.Archive) {
    throw new Error(
      'Sherpa-ONNX native module is not available. Run an EAS / native Dev Client build (not Expo Go).'
    );
  }

  const FileSystem = getFileSystem();
  const voicesRootUri = getVoicesRootUri();
  await FileSystem.makeDirectoryAsync(voicesRootUri, { intermediates: true });

  const expectedFolderUri = `${voicesRootUri}${archive.folderName}/`;
  const existing = await inspectVoiceDirectory(expectedFolderUri);
  if (existing) {
    return {
      modelDir: normalizeFsPath(existing.modelDirUri),
      modelFile: existing.modelFile,
      tokensFile: existing.tokensFile,
      dataDir: existing.dataDir,
      downloadMs: 0,
    };
  }

  const t0 = Date.now();
  const archiveUri = `${voicesRootUri}${archive.archiveName}`;
  await FileSystem.deleteAsync(archiveUri, { idempotent: true });

  onProgress?.({
    stage: 'downloading',
    progress: 0,
    message: `Downloading ${archive.voiceId} (~${archive.approxSizeMb} MB)...`,
  });

  const downloadResumable = FileSystem.createDownloadResumable(
    archive.url,
    archiveUri,
    {},
    (dp) => {
      const pct =
        dp.totalBytesExpectedToWrite > 0
          ? dp.totalBytesWritten / dp.totalBytesExpectedToWrite
          : undefined;
      const pctLabel = pct !== undefined ? ` ${Math.round(pct * 100)}%` : '';
      onProgress?.({
        stage: 'downloading',
        progress: pct,
        message: `Downloading ${archive.voiceId}${pctLabel}...`,
      });
    }
  );

  const dlResult = await downloadResumable.downloadAsync();
  if (!dlResult || !dlResult.uri) {
    throw new Error(`Failed to download voice archive from ${archive.url}`);
  }

  onProgress?.({
    stage: 'extracting',
    message: `Extracting ${archive.voiceId} assets...`,
  });

  const extractRes = await sherpa.Archive.extractTarBz2(
    normalizeFsPath(dlResult.uri),
    normalizeFsPath(voicesRootUri)
  );
  await FileSystem.deleteAsync(archiveUri, { idempotent: true });

  if (!extractRes?.success) {
    throw new Error(extractRes?.message || `Failed to extract ${archive.archiveName}`);
  }

  const resolved =
    (await inspectVoiceDirectory(expectedFolderUri)) ||
    (await inspectVoiceDirectory(voicesRootUri));

  if (!resolved) {
    throw new Error(`Extracted ${archive.archiveName}, but could not locate .onnx / tokens.txt.`);
  }

  return {
    modelDir: normalizeFsPath(resolved.modelDirUri),
    modelFile: resolved.modelFile,
    tokensFile: resolved.tokensFile,
    dataDir: resolved.dataDir,
    downloadMs: Date.now() - t0,
  };
}

let activeVoiceId: string | null = null;
let activeSampleRate = 0;
let pendingInitPromise: Promise<{ voiceId: string; sampleRate: number; downloadMs: number; initMs: number }> | null = null;
let pendingInitVoiceId: string | null = null;

export async function initPiperVoice(
  voiceId = 'en_US-ryan-medium',
  onProgress?: (event: PiperProgressEvent) => void
): Promise<{ voiceId: string; sampleRate: number; downloadMs: number; initMs: number }> {
  const sherpa = getSherpaOnnx();
  if (!sherpa || !sherpa.TTS) {
    throw new Error(
      'Sherpa-ONNX native module is not loaded. Build with Expo Dev Client / Gradle instead of Expo Go.'
    );
  }

  if (activeVoiceId === voiceId && sherpa.TTS.isInitialized()) {
    return {
      voiceId,
      sampleRate: activeSampleRate || sherpa.TTS.getSampleRate(),
      downloadMs: 0,
      initMs: 0,
    };
  }

  if (pendingInitPromise && pendingInitVoiceId === voiceId) {
    return pendingInitPromise;
  }

  pendingInitVoiceId = voiceId;
  pendingInitPromise = (async () => {
    const assets = await ensureVoiceDownloaded(voiceId, onProgress);

    onProgress?.({
      stage: 'initializing',
      message: `Loading ${voiceId} ONNX model...`,
    });

    if (sherpa.TTS.isInitialized()) {
      await sherpa.TTS.release().catch(() => {});
      activeVoiceId = null;
    }

    const tInit = Date.now();
    const config: TtsModelConfig = {
      modelDir: assets.modelDir,
      ttsModelType: 'vits',
      modelFile: assets.modelFile,
      tokensFile: assets.tokensFile,
      dataDir: assets.dataDir,
      numThreads: 2,
      provider: 'cpu',
      debug: false,
      noiseScale: 0.667,
      noiseScaleW: 0.8,
      lengthScale: 1.0,
    };

    const initRes = await sherpa.TTS.initialize(config);
    if (!initRes?.success) {
      throw new Error(initRes?.error || `Failed to initialize Piper voice ${voiceId}`);
    }

    activeVoiceId = voiceId;
    activeSampleRate = initRes.sampleRate || sherpa.TTS.getSampleRate();

    return {
      voiceId,
      sampleRate: activeSampleRate,
      downloadMs: assets.downloadMs,
      initMs: Date.now() - tInit,
    };
  })();

  try {
    return await pendingInitPromise;
  } finally {
    pendingInitPromise = null;
    pendingInitVoiceId = null;
  }
}

/** Voices that are spoken by the OS text-to-speech engine instead of Piper. */
export function isSystemSpeechVoice(voiceId?: string | null): boolean {
  return /^(he|ja)(_|-|$)/i.test(String(voiceId || ''));
}

export function systemSpeechLanguage(voiceId?: string | null): string {
  const prefix = String(voiceId || '').slice(0, 2).toLowerCase();
  if (prefix === 'he') return 'he-IL';
  if (prefix === 'ja') return 'ja-JP';
  return 'en-US';
}

function getExpoSpeech(): typeof import('expo-speech') | null {
  try {
    if (typeof require !== 'function') return null;
    return require('expo-speech') as typeof import('expo-speech');
  } catch {
    return null;
  }
}

/** Preferred Android voice per language (chosen by ear on a test device). */
const DEFAULT_SYSTEM_VOICES: Record<string, string> = {
  he: 'he-il-x-heb-local',
};

/**
 * Picks an OS voice for a language, preferring one whose id/name is labelled male.
 * Android's voice list has no gender field, so this relies on the engine's naming.
 */
export function pickSystemVoice<T extends { identifier?: string; name?: string; language?: string }>(
  voices: T[],
  langPrefix: string
): T | undefined {
  const matching = voices.filter((v) => (v.language || '').toLowerCase().startsWith(langPrefix));
  return matching.find((v) => {
    const label = `${v.identifier || ''} ${v.name || ''}`;
    return /(^|[^a-z])male([^a-z]|$)/i.test(label) && !/female/i.test(label);
  });
}

async function speakWithSystemTts(
  cleanText: string,
  voiceId: string,
  speed: number,
  onProgress?: (event: PiperProgressEvent) => void
): Promise<PiperSpeakResult> {
  const Speech = getExpoSpeech();
  if (!Speech) {
    throw new Error('System speech module (expo-speech) is not available in this build.');
  }
  const language = systemSpeechLanguage(voiceId);
  const prefix = language.split('-')[0];

  const voices = await Speech.getAvailableVoicesAsync();
  const hasVoice = voices.some((v) => (v.language || '').toLowerCase().startsWith(prefix));
  if (!hasVoice) {
    throw new Error(
      `No ${language} voice is installed for the Android speech engine. Open Android Settings > System > Languages > Text-to-speech output, and install the voice data for this language in Google Speech Services.`
    );
  }

  const picked =
    voices.find((v) => v.identifier === DEFAULT_SYSTEM_VOICES[prefix]) ||
    pickSystemVoice(voices, prefix);

  onProgress?.({ stage: 'generating', message: 'Speaking with the Android system voice...' });
  const t0 = Date.now();
  await new Promise<void>((resolve, reject) => {
    Speech.speak(cleanText, {
      language,
      voice: picked?.identifier,
      // The Hebrew UI copy uses masculine forms; lower the pitch when no male-labelled voice exists.
      pitch: prefix === 'he' && !picked ? 0.8 : 1.0,
      rate: speed,
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: (err) => reject(err instanceof Error ? err : new Error(String(err))),
    });
  });
  onProgress?.({ stage: 'ready', message: 'Finished speaking.' });
  return {
    success: true,
    voiceId,
    sampleRate: 0,
    downloadMs: 0,
    initMs: 0,
    synthMs: Date.now() - t0,
  };
}

export async function speakOffline(
  text: string,
  options: {
    voiceId?: string;
    speed?: number;
    onProgress?: (event: PiperProgressEvent) => void;
  } = {}
): Promise<PiperSpeakResult> {
  const cleanText = stripMarkdownForSpeech(text);
  if (!cleanText) {
    throw new Error('Nothing to speak after formatting.');
  }

  if (isSystemSpeechVoice(options.voiceId)) {
    return speakWithSystemTts(
      cleanText,
      options.voiceId as string,
      options.speed ?? 1.0,
      options.onProgress
    );
  }

  const sherpa = getSherpaOnnx();
  if (!sherpa || !sherpa.TTS) {
    throw new Error(
      'Sherpa-ONNX native module is not available in this runtime (requires native Android/iOS build).'
    );
  }

  const targetVoice = options.voiceId || 'en_US-ryan-medium';
  const initMeta = await initPiperVoice(targetVoice, options.onProgress);

  options.onProgress?.({
    stage: 'generating',
    message: 'Synthesizing offline audio...',
  });

  const tSynth = Date.now();
  const genRes = await sherpa.TTS.generateSpeech(cleanText, {
    speakerId: 0,
    speakingRate: options.speed ?? 1.0,
    playAudio: true,
  });

  if (!genRes?.success) {
    throw new Error('Offline Piper TTS speech synthesis failed.');
  }

  options.onProgress?.({
    stage: 'ready',
    message: 'Finished speaking.',
  });

  return {
    success: true,
    voiceId: targetVoice,
    filePath: genRes.filePath,
    sampleRate: initMeta.sampleRate,
    downloadMs: initMeta.downloadMs,
    initMs: initMeta.initMs,
    synthMs: Date.now() - tSynth,
  };
}

export async function stopOfflineSpeech(): Promise<void> {
  try {
    await getExpoSpeech()?.stop();
  } catch {
    // Ignore stop errors when idle
  }
  const sherpa = getSherpaOnnx();
  if (!sherpa?.TTS) return;
  try {
    await sherpa.TTS.stopSpeech();
  } catch {
    // Ignore stop errors when idle
  }
}

export async function clearDownloadedPiperVoices(): Promise<void> {
  const sherpa = getSherpaOnnx();
  if (sherpa?.TTS?.isInitialized()) {
    await sherpa.TTS.release().catch(() => {});
  }
  activeVoiceId = null;
  activeSampleRate = 0;

  const FileSystem = getFileSystem();
  const voicesRootUri = getVoicesRootUri();
  await FileSystem.deleteAsync(voicesRootUri, { idempotent: true });
}

export async function getPiperDiagnostics(): Promise<PiperDiagnostics> {
  const sherpa = getSherpaOnnx();
  if (!sherpa) {
    return {
      nativeAvailable: false,
      libraryLoaded: false,
      libraryStatus: 'Native @siteed/sherpa-onnx.rn module unavailable (Expo Go or web/node test).',
      activeVoiceId: null,
      sampleRate: 0,
      cachedFolders: [],
    };
  }

  let validation: ValidateResult = { loaded: false, status: 'Unknown' };
  try {
    validation = await sherpa.validateLibraryLoaded();
  } catch (err: any) {
    validation = { loaded: false, status: err?.message || String(err) };
  }

  let cachedFolders: string[] = [];
  try {
    const FileSystem = getFileSystem();
    const root = getVoicesRootUri();
    const info = await FileSystem.getInfoAsync(root);
    if (info.exists && info.isDirectory) {
      cachedFolders = await FileSystem.readDirectoryAsync(root);
    }
  } catch {
    // Ignore directory read errors
  }

  return {
    nativeAvailable: true,
    libraryLoaded: Boolean(validation.loaded),
    libraryStatus: validation.status || (validation.loaded ? 'Loaded' : 'Not loaded'),
    activeVoiceId,
    sampleRate: activeSampleRate,
    cachedFolders,
  };
}
