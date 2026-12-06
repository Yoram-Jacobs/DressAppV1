# Piper TTS Mobile Integration Guide (Piper v1.8.0 & Sherpa-ONNX v1.13.8)

This guide documents how to integrate **Piper TTS (`v1.8.0`)** via **`OHF-Voice/piper1-gpl`** and **`Sherpa-ONNX` (`v1.13.8`)** as a 100% offline, on-device text-to-speech solution across React Native (Expo SDK 57), Native Android (Kotlin), and Native iOS (Swift).

> **Version Baseline (December 2026)**
> - **Piper TTS Engine:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), released September 4, 2026; PyPI `piper-tts==1.8.0`).
> - **Sherpa-ONNX Mobile Runtime:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), bundling **`onnxruntime v1.28.2`**. *(Note: `sherpa-onnx v2.0.x` was also introduced in October–November 2026, while mobile ecosystem bindings target `v1.12.x`–`v1.13.x`.)*
>
> **DressApp as shipped (December 2026):** `apps/mobile` uses **`@siteed/sherpa-onnx.rn@1.3.1`**, which bundles the Sherpa-ONNX native runtime **`v1.13.0`**, loads Piper voice archives from the `k2-fsa/sherpa-onnx` `tts-models` release, and speaks **Hebrew and Japanese with the Android system voice** (`expo-speech`). See [4. Shipped Mobile Implementation](#-4-shipped-mobile-implementation-dressapp).

---

## 🏛️ What's New in Piper `v1.8.0` & Architecture

### Key `v1.8.0` Upgrades
1. **Low-Latency Streaming for Split Models (`libpiper`)**:
   - Models can be split into an encoder and decoder using:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     This outputs `model.encoder.onnx` and `model.decoder.onnx` (including `fp16` decoder support with automatic `float16` latent conversion).
   - When placed together, `libpiper` (`piper_create`) automatically detects them and runs overlapping chunked decoding adapted to measured decoder throughput, dropping **time-to-first-audio to ~0.2 s** instead of waiting for full-sentence synthesis.
2. **Phonemizer Upgrades & Strict Validation**:
   - Added **`HebrewPhonemizer`** (Nakdimon-based diacritics/niqqud handling) in `piper.train.infer_torch` and a native **Thai phonemizer (`TLTK`)**, alongside an updated bundled `espeak-ng`.
   - Unsupported phoneme types now raise an explicit `ValueError` instead of silently falling back to corrupted `espeak-ng` output.
3. **~3× Faster Multi-Threaded Inference (`libpiper`)**:
   - Fixed single-thread `onnxruntime` bottlenecks in `libpiper`. Inference now auto-scales intra-op threads to performance cores on Apple Silicon and half of available hardware threads elsewhere (capped at 4).
4. **C++ / Platform Fixes**:
   - Ported the `libpiper` C++ CLI, added default speaker IDs for multi-speaker voices, fixed empty-text WAV header crashes, and improved Windows MSVC/MSYS2 DLL packaging.

### Companion Voice Assets
On-device speech synthesis via Piper + Sherpa-ONNX requires the following per-voice assets (hosted remotely and downloaded on demand):
1. **Model file (`*.onnx`, or split `*.encoder.onnx` + `*.decoder.onnx`)**: Compiled VITS neural network weights.
2. **Configuration file (`*.onnx.json`)**: Voice metadata, phoneme rules, and speaker IDs.
3. **Tokens file (`tokens.txt`)**: Maps phonemes/characters to integer IDs matching the model's output dictionary layers.
4. **Lexicon file (`lexicon.txt`, optional depending on model)**: Space-separated word-to-phoneme overrides.
5. **Phonemizer data directory (`espeak-ng-data`)**: Compiled language/phoneme assets from `espeak-ng` (or Nakdimon rules for Hebrew).

#### Example Formats

`lexicon.txt`:
```text
a ah
about ah b aw t
dress d r eh s
app ae p
```

`tokens.txt`:
```text
<pad> 0
<bos> 1
<eos> 2
a 3
b 4
ah 5
```

### 13-Language Default Voice Matrix (DressApp)

DressApp automatically maps the user's interface language to its default voice on registration and language change. Eleven languages use offline Piper voices; Hebrew and Japanese use the Android system voice (see [4. Shipped Mobile Implementation](#-4-shipped-mobile-implementation-dressapp)):

| Locale | Language | Default Voice ID | Engine | Notes |
|---|---|---|---|---|
| `en` | English | `en_US-ryan-medium` | Piper (offline) | Also supports `en_US-amy-low` (Female) |
| `he` | Hebrew (`עברית`) | `he_IL-hebrew-medium` | Android system voice | Spoken with `he-il-x-heb-local` via `expo-speech`; the Hebrew Piper model needs a phonemizer that Sherpa-ONNX does not include |
| `ar` | Arabic (`العربية`) | `ar_JO-kareem-low` | Piper (offline) | Jordanian Arabic (`ar_JO`) |
| `es` | Spanish (`Español`) | `es_ES-carl-medium` | Piper (offline) | Downloads archive `vits-piper-es_ES-davefx-medium` |
| `fr` | French (`Français`) | `fr_FR-siwis-medium` | Piper (offline) | Replaced `fr_FR-gilles-low`, which sounded off |
| `de` | German (`Deutsch`) | `de_DE-thorsten-medium` | Piper (offline) | High-clarity standard German |
| `it` | Italian (`Italiano`) | `it_IT-riccardo-medium` | Piper (offline) | Downloads archive `vits-piper-it_IT-riccardo-x_low` |
| `pt` | Portuguese (`Português`) | `pt_BR-faber-medium` | Piper (offline) | Brazilian Portuguese |
| `nl` | Dutch (`Nederlands`) | `nl_NL-alex-medium` | Piper (offline) | Downloads archive `vits-piper-nl_NL-alex-medium` |
| `ru` | Russian (`Русский`) | `ru_RU-dmitri-medium` | Piper (offline) | Standard Russian |
| `zh` | Chinese (`中文`) | `zh_CN-huayan-medium` | Piper (offline) | Mandarin Chinese |
| `ja` | Japanese (`日本語`) | `ja_JP-koko-medium` | Android system voice | No Sherpa-ONNX Piper archive is published for Japanese |
| `hi` | Hindi (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (offline) | Downloads archive `vits-piper-hi_IN-rohan-medium` |

### ⚖️ Licensing Boundary (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** is licensed under **GPL-3.0**. Linking `libpiper` directly into a closed-source commercial mobile binary triggers GPL-3.0 copyleft obligations unless isolated via separate process/IPC boundaries.
* **`k2-fsa/sherpa-onnx`** is licensed under **Apache-2.0**, making its core C++/ONNX Runtime Mobile wrapper friendly for commercial apps. However, if your voice relies on **`espeak-ng-data`** (`espeak-ng` is **GPL-3.0**) or GPL/CC-BY-NC voice checkpoints, verify both phonemizer and individual voice model licenses on Hugging Face (`rhasspy/piper-voices`) before commercial distribution.

---

## ⚛️ 1. React Native / Expo Bindings Audit (Expo SDK 57 / RN 0.86.3)

DressApp Mobile (`apps/mobile`) runs **Expo SDK `~57.0.20`** with **React Native `0.86.3`** (New Architecture enabled). Because Sherpa-ONNX bundles native C++ / ONNX Runtime binaries, **it cannot run inside Expo Go** — any React Native integration requires **EAS Dev Client / `npx expo prebuild`** (native binary rebuild).

### Wrapper Comparison (`v1.13.x` Alignment)

| Package | Maintainer | Architecture & Platforms | Upstream `sherpa-onnx` Alignment | Status for DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | RN New Architecture **TurboModule** + built-in **Expo config plugin** (`iOS`, `Android`) | Pinned to **`v1.12.x`** (e.g., `1.12.35`); **not yet bumped to `v1.13.x`** | **Recommended primary candidate** for native mobile once `v1.13.x` lands (or usable today on `v1.12.x` for Piper VITS models) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Expo/RN module (`iOS`, `Android`, **Web WASM**), pairs with `@siteed/audio-studio` | npm `v1.3.1` bundles upstream `v1.13.0` binaries | **Adopted by DressApp** (`1.3.1`); needs the `patch-package` fix described in section 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Legacy bare RN bridge (`iOS`, `Android`) | Lags `v1.13.x` (last active Jan 2026; open Expo asset bugs) | **Deprecated / Not Recommended** for DressApp |

### Expo SDK 57 Pattern (`expo-file-system` + Sherpa-ONNX Wrapper)

Download and extract voice models on demand into `FileSystem.documentDirectory` (never bundle large `.onnx` checkpoints inside the binary):

```typescript
import * as FileSystem from 'expo-file-system';
// Using @siteed/sherpa-onnx.rn or react-native-sherpa-onnx inside an EAS Dev Client build
// Example conceptual initialization targeting Sherpa-ONNX VITS/Piper configuration:

const VOICE_BASE_URL = 'https://cdn.dressapp.co/piper-voices/en_US-ryan-medium';

export async function initializePiperOfflineTts(
  ttsClient: { init: (cfg: Record<string, unknown>) => Promise<void> },
  voiceId = 'en_US-ryan-medium'
) {
  const targetDir = `${FileSystem.documentDirectory}piper_assets/${voiceId}`;
  const modelPath = `${targetDir}/${voiceId}.onnx`;
  const tokensPath = `${targetDir}/tokens.txt`;
  const dataDir = `${targetDir}/espeak-ng-data`;

  const dirInfo = await FileSystem.getInfoAsync(targetDir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(targetDir, { intermediates: true });
    await Promise.all([
      FileSystem.downloadAsync(`${VOICE_BASE_URL}/${voiceId}.onnx`, modelPath),
      FileSystem.downloadAsync(`${VOICE_BASE_URL}/tokens.txt`, tokensPath),
      // Fetch/unpack espeak-ng-data archive into targetDir
    ]);
  }

  await ttsClient.init({
    model: {
      vits: {
        model: modelPath,
        lexicon: '',
        tokens: tokensPath,
        dataDir,
        noiseScale: 0.667,
        noiseScaleW: 0.8,
        lengthScale: 1.0,
      },
      numThreads: 2,
      debug: false,
      provider: 'cpu',
    },
    maxNumSentences: 1,
  });
}
```

---

## 🤖 2. Native Android (Kotlin) — `sherpa-onnx v1.13.8`

`k2-fsa/sherpa-onnx` Android artifacts are distributed via **JitPack** or prebuilt `.aar` archives from [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (with optional static `onnxruntime v1.28.2` linking).

### Gradle Setup (JitPack)

In `settings.gradle.kts`:
```kotlin
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven { url = uri("https://jitpack.io") }
    }
}
```

In `app/build.gradle.kts`:
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### Core Kotlin Wrapper (`kotlin-api/Tts.kt`)

In `v1.13.x`, `OfflineTtsVitsModelConfig` is nested inside `OfflineTtsModelConfig`, which is passed to `OfflineTtsConfig`, and `OfflineTts` takes `(assetManager, config)` (`assetManager = null` when loading downloaded models from filesystem paths like `context.filesDir`, or `context.assets` when loading from APK assets):

```kotlin
import android.content.Context
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

class OnDeviceTtsEngine(private val context: Context) {
    @Volatile
    private var ttsEngine: OfflineTts? = null

    suspend fun initializeEngine(
        modelPath: String,
        tokensPath: String,
        dataDirPath: String,
        lexiconPath: String = ""
    ) = withContext(Dispatchers.IO) {
        val vitsConfig = OfflineTtsVitsModelConfig(
            model = modelPath,
            lexicon = lexiconPath,
            tokens = tokensPath,
            dataDir = dataDirPath,
            noiseScale = 0.667f,
            noiseScaleW = 0.8f,
            lengthScale = 1.0f
        )

        val modelConfig = OfflineTtsModelConfig(
            vits = vitsConfig,
            numThreads = 2,
            debug = false,
            provider = "cpu" // Use "cpu" or compiled hardware delegate (e.g., QNN/NNAPI)
        )

        val ttsConfig = OfflineTtsConfig(
            model = modelConfig,
            maxNumSentences = 1
        )

        // assetManager = null when loading from filesystem (context.filesDir);
        // pass context.assets only when loading bundled assets/.
        ttsEngine = OfflineTts(assetManager = null, config = ttsConfig)
    }

    fun synthesizeTextToWav(
        text: String,
        outputFilename: String,
        speakerId: Int = 0,
        speed: Float = 1.0f
    ): File {
        val engine = ttsEngine ?: throw IllegalStateException("TTS Engine not initialized")
        val audio = engine.generate(text = text, sid = speakerId, speed = speed)
        val targetFile = File(context.filesDir, outputFilename)
        audio.save(targetFile.absolutePath)
        return targetFile
    }
}
```

---

## 🍏 3. Native iOS (Swift) — `sherpa-onnx v1.13.8`

### Distribution Options
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` ships a root `Package.swift` (with SPM iOS target/example fixes included in `v1.13.6+`), allowing direct integration via Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: Build universal slices locally from macOS and embed `sherpa-onnx.xcframework` + `onnxruntime.xcframework` with a C bridging header. *(For App Store Connect archiving, strip simulator `x86_64` / `arm64-simulator` slices if embedding manually.)*

### Core Swift Wrapper (`SherpaOnnxOfflineTts`)

```swift
import Foundation
import sherpaonnx // or bridging header exposing SherpaOnnx C/Swift APIs

final class PiperTTSWrapper {
    static let shared = PiperTTSWrapper() // Singleton to prevent RAM spikes & Jetsam kills
    private var tts: SherpaOnnxOfflineTts?

    private init() {}

    func initializeEngine(
        modelPath: String,
        tokensPath: String,
        dataDirPath: String,
        lexiconPath: String = "",
        completion: @escaping (Bool) -> Void
    ) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let vitsConfig = SherpaOnnxOfflineTtsVitsModelConfig(
                model: modelPath,
                lexicon: lexiconPath,
                dataDir: dataDirPath,
                dictDir: "",
                tokens: tokensPath,
                noiseScale: 0.667,
                noiseScaleW: 0.8,
                lengthScale: 1.0
            )

            let modelConfig = SherpaOnnxOfflineTtsModelConfig(
                vits: vitsConfig,
                numThreads: 2, // Ideal for Apple Silicon efficiency/performance cores
                debug: 0,
                provider: "cpu" // or "coreml" when compiled with CoreML EP
            )

            var ttsConfig = SherpaOnnxOfflineTtsConfig(
                model: modelConfig,
                ruleFsts: "",
                maxNumSentences: 1
            )

            self?.tts = SherpaOnnxOfflineTts(config: &ttsConfig)
            completion(self?.tts != nil)
        }
    }

    func speakText(text: String, speakerId: Int = 0, speed: Float = 1.0) -> (samples: [Float], sampleRate: Int32)? {
        guard let engine = tts else { return nil }
        let audio = engine.generate(text: text, sid: speakerId, speed: speed)
        return (audio.samples, Int32(audio.sampleRate))
    }
}
```

---

## 🧩 4. Shipped Mobile Implementation (DressApp)

This section records what `apps/mobile` actually does today, including the problems found while testing on a physical Android phone.

### Code Map
| File | Role |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Singleton service: downloads and extracts Piper archives, initializes one `OfflineTts`, speaks, stops, clears voices; routes Hebrew and Japanese to the Android system voice |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | **Play reply** / **Stop speaking** button on assistant messages |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Offline Piper TTS Test Bench** with one chip per language (**Me → More → Developer & Cache Tools**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | `patch-package` fix applied on every install (see below) |

### Voice Routing
1. Voice IDs that start with `he` or `ja` are spoken by the Android system engine through `expo-speech` (`Speech.speak`). Hebrew uses the voice `he-il-x-heb-local`, selected by ear on a test phone. If that voice is missing, the app falls back to a voice labelled male, then to a lowered pitch (`0.8`).
2. Every other voice ID is looked up in `PIPER_VOICE_ARCHIVES`, downloaded once from `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (about 25–64 MB), extracted into `documentDirectory/piper-voices/`, and played through one persistent `OfflineTts` instance.
3. If the Hebrew or Japanese voice data is not installed on the phone, the app shows an error that points to **Android Settings → System → Languages → Text-to-speech output**.

### Lessons Learned (Read Before Changing Voices)
* **Why Hebrew is not Piper.** The community Hebrew model (`thewh1teagle/piper-he-noa`) declares `phoneme_type: "hebrew"` in its `.onnx.json`: it was trained on phonemes from a separate Hebrew phonemizer, not `espeak-ng`. Sherpa-ONNX only offers `espeak-ng`, so the model received the wrong input and produced unclear speech. Only models with an `espeak` phoneme type are safe to use.
* **Archive names must exist.** Italian and Dutch pointed at archives that were never published (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Always check the asset list of the `tts-models` release before adding a voice.
* **`tokens.txt` needs LF line endings.** Sherpa-ONNX reads the first line (the space token) incorrectly when it ends in `\r\n`, registers the digit `3` twice, and aborts the app with `Duplicated token 3`. Write `tokens.txt` with `\n` only.
* **`@siteed/sherpa-onnx.rn@1.3.1` Kotlin wrapper is out of date.** Its native library is Sherpa-ONNX `v1.13.0`, which expects `OfflineTtsZipVoiceModelConfig` and `OfflineTtsSupertonicModelConfig` on `OfflineTtsModelConfig`; the wrapper's `Tts.kt` lacked them, so the first synthesis call crashed with `ClassNotFoundException`. The patch adds both classes and is applied automatically by `patch-package` (`postinstall` in `apps/mobile/package.json`).
* **NDK version.** The Android build uses `ndkVersion = "27.0.12077973"` in `apps/mobile/android/build.gradle`. NDK `27.1.12297006` was missing `libc.so`, which broke the `react-native-worklets` CMake step.
* **No Expo Go.** The app needs a native Dev Client build.
* **Clear Voices deletes every downloaded voice**, including any voice copied in by hand during testing.

### Testing Checklist
1. Install the debug build on an Android phone and open **Me → More → Developer & Cache Tools**.
2. Pick each language chip and tap **Test Offline Piper TTS**. Piper languages download on first use, so use Wi-Fi.
3. For Hebrew and Japanese, confirm the Google Speech Services voice data is installed.
4. In **Stylist**, tap **Play reply** on an assistant message in each language.

---

## ⚠️ Essential Engineering Checklist for Production

* **Memory Management & Singletons**: Never instantiate `OfflineTts` per speech call. Loading `.onnx` graphs into RAM repeatedly triggers Android OOM kills or iOS Jetsam termination. Always wrap `OfflineTts` in a single persistent Singleton instance.
* **Streaming & Low-Latency Playback**: Standard VITS synthesis outputs full-sentence PCM arrays; pair sentence-boundary chunking with **Piper `v1.8.0` split models** (`encoder.onnx` + `decoder.onnx`) where `libpiper` is used, cutting first-audio latency to ~0.2 s.
* **AV Foundation Binding (iOS)**: Map generated `[Float]` PCM samples and `sampleRate` into an `AVAudioPCMBuffer` scheduled on an `AVAudioEngine` / `AVAudioPlayerNode` for gapless playback.
* **Background Asset Downloads**: Fetch voice archives (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) on demand from a CDN or Hugging Face (`rhasspy/piper-voices`) using background download APIs (`expo-file-system` background tasks or `react-native-background-downloader`) so OS app suspension does not interrupt multi-megabyte downloads.
* **Voice Files:** `tokens.txt` must use `\n` line endings, and any archive URL must exist in the `tts-models` release before it is added to the app.
* **Hardware Acceleration (`v1.13.8`)**: `sherpa-onnx v1.13.8` bundles `onnxruntime v1.28.2` with expanded NPU/delegate support (including Qualcomm QNN on Android and CoreML options on Apple Silicon), though `"cpu"` remains the most predictable baseline across VITS phonemized graphs.
