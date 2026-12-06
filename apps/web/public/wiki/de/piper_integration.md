# Leitfaden zur mobilen Integration von Piper TTS (Piper v1.8.0 & Sherpa-ONNX v1.13.8)

Dieser Leitfaden beschreibt die Integration von **Piper TTS (`v1.8.0`)** über **`OHF-Voice/piper1-gpl`** und **`Sherpa-ONNX` (`v1.13.8`)** als vollständig offline-fähige On-Device-Text-to-Speech-Lösung für React Native (Expo SDK 57), natives Android (Kotlin) und natives iOS (Swift).

> **Versionsbasis (Dezember 2026)**
> - **Piper TTS Engine:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), veröffentlicht am 4. September 2026; PyPI `piper-tts==1.8.0`).
> - **Sherpa-ONNX Mobile Runtime:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), gebündelt mit **`onnxruntime v1.28.2`**. *(Hinweis: `sherpa-onnx v2.0.x` wurde ebenfalls im Oktober–November 2026 eingeführt, während mobile Ökosystem-Bindings auf `v1.12.x`–`v1.13.x` ausgerichtet sind.)*
>
> **DressApp im ausgelieferten Stand (Dezember 2026):** `apps/mobile` verwendet **`@siteed/sherpa-onnx.rn@1.3.1`**, das die native Sherpa-ONNX-Runtime **`v1.13.0`** bündelt, Piper-Stimmarchive aus dem `tts-models`-Release von `k2-fsa/sherpa-onnx` lädt und **Hebräisch sowie Japanisch mit der Android-Systemstimme** (`expo-speech`) spricht. Siehe [4. Ausgelieferte Mobile-Implementierung](#-4-ausgelieferte-mobile-implementierung-dressapp).

---

## 🏛️ Neuerungen in Piper `v1.8.0` & Architektur

### Zentrale Upgrades in `v1.8.0`
1. **Streaming mit geringer Latenz für geteilte Modelle (`libpiper`)**:
   - Modelle lassen sich wie folgt in einen Encoder und einen Decoder aufteilen:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     Dadurch werden `model.encoder.onnx` und `model.decoder.onnx` ausgegeben (einschließlich `fp16`-Decoder-Unterstützung mit automatischer `float16`-Latent-Konvertierung).
   - Liegen beide Dateien zusammen vor, erkennt `libpiper` (`piper_create`) sie automatisch und führt eine überlappende blockweise Decodierung durch, die sich an den gemessenen Decoder-Durchsatz anpasst. Dies reduziert die **Time-to-First-Audio auf ca. 0,2 s**, anstatt auf die Synthese des gesamten Satzes warten zu müssen.
2. **Phonemizer-Upgrades & strikte Validierung**:
   - **`HebrewPhonemizer`** (Nakdimon-basierte Diakritika-/Niqqud-Verarbeitung) wurde in `piper.train.infer_torch` ergänzt, zusammen mit einem nativen **Thai-Phonemizer (`TLTK`)** sowie einer aktualisierten gebündelten `espeak-ng`-Version.
   - Nicht unterstützte Phonem-Typen lösen nun explizit einen `ValueError` aus, anstatt stillschweigend auf fehlerhafte `espeak-ng`-Ausgaben zurückzufallen.
3. **Ca. 3× schnellere Multi-Thread-Inferenz (`libpiper`)**:
   - Single-Thread-Engpässe von `onnxruntime` in `libpiper` wurden behoben. Die Inferenz skaliert Intra-Op-Threads nun automatisch auf die Performance-Kerne bei Apple Silicon und auf die Hälfte der verfügbaren Hardware-Threads auf anderen Systemen (begrenzt auf maximal 4).
4. **C++- und Plattform-Korrekturen**:
   - Die `libpiper`-C++-CLI wurde portiert, Standard-Sprecher-IDs für Multi-Speaker-Stimmen wurden ergänzt, Abstürze beim WAV-Header bei leerem Text behoben und die Windows-MSVC/MSYS2-DLL-Paketierung verbessert.

### Zugehörige Sprach-Assets
Die On-Device-Sprachsynthese über Piper + Sherpa-ONNX erfordert die folgenden Assets pro Stimme (remote gehostet und bei Bedarf heruntergeladen):
1. **Modelldatei (`*.onnx` oder geteilt `*.encoder.onnx` + `*.decoder.onnx`)**: Kompilierte Gewichte des neuronalen VITS-Netzwerks.
2. **Konfigurationsdatei (`*.onnx.json`)**: Stimm-Metadaten, Phonem-Regeln und Sprecher-IDs.
3. **Token-Datei (`tokens.txt`)**: Ordnet Phoneme und Zeichen ganzzahligen IDs zu, die den Ausgabeschichten des Modellwörterbuchs entsprechen.
4. **Lexikon-Datei (`lexicon.txt`, je nach Modell optional)**: Durch Leerzeichen getrennte manuelle Wort-zu-Phonem-Überschreibungen.
5. **Phonemizer-Datenverzeichnis (`espeak-ng-data`)**: Kompilierte Sprach- und Phonem-Assets aus `espeak-ng` (oder Nakdimon-Regeln für Hebräisch).

#### Beispielformate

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

### Standard-Stimmenmatrix für 13 Sprachen (DressApp)

DressApp ordnet die Oberflächensprache bei der Registrierung sowie bei einem Sprachwechsel automatisch der jeweiligen Standardstimme zu. Elf Sprachen nutzen Offline-Piper-Stimmen; Hebräisch und Japanisch nutzen die Android-Systemstimme (siehe [4. Ausgelieferte Mobile-Implementierung](#-4-ausgelieferte-mobile-implementierung-dressapp)):

| Locale | Sprache | Standard-Voice-ID | Engine | Hinweise |
|---|---|---|---|---|
| `en` | Englisch (`English`) | `en_US-ryan-medium` | Piper (offline) | Unterstützt außerdem `en_US-amy-low` (weiblich) |
| `he` | Hebräisch (`עברית`) | `he_IL-hebrew-medium` | Android-Systemstimme | Gesprochen mit `he-il-x-heb-local` über `expo-speech`; das hebräische Piper-Modell benötigt einen Phonemizer, den Sherpa-ONNX nicht enthält |
| `ar` | Arabisch (`العربية`) | `ar_JO-kareem-low` | Piper (offline) | Jordanisches Arabisch (`ar_JO`) |
| `es` | Spanisch (`Español`) | `es_ES-carl-medium` | Piper (offline) | Lädt das Archiv `vits-piper-es_ES-davefx-medium` herunter |
| `fr` | Französisch (`Français`) | `fr_FR-siwis-medium` | Piper (offline) | Ersetzte `fr_FR-gilles-low`, das unnatürlich klang |
| `de` | Deutsch | `de_DE-thorsten-medium` | Piper (offline) | Klares Standarddeutsch |
| `it` | Italienisch (`Italiano`) | `it_IT-riccardo-medium` | Piper (offline) | Lädt das Archiv `vits-piper-it_IT-riccardo-x_low` herunter |
| `pt` | Portugiesisch (`Português`) | `pt_BR-faber-medium` | Piper (offline) | Brasilianisches Portugiesisch |
| `nl` | Niederländisch (`Nederlands`) | `nl_NL-alex-medium` | Piper (offline) | Lädt das Archiv `vits-piper-nl_NL-alex-medium` herunter |
| `ru` | Russisch (`Русский`) | `ru_RU-dmitri-medium` | Piper (offline) | Standard-Russisch |
| `zh` | Chinesisch (`中文`) | `zh_CN-huayan-medium` | Piper (offline) | Mandarin-Chinesisch |
| `ja` | Japanisch (`日本語`) | `ja_JP-koko-medium` | Android-Systemstimme | Für Japanisch ist kein Sherpa-ONNX-Piper-Archiv veröffentlicht |
| `hi` | Hindi (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (offline) | Lädt das Archiv `vits-piper-hi_IN-rohan-medium` herunter |

### ⚖️ Lizenzgrenzen (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** steht unter der **GPL-3.0**-Lizenz. Das direkte Linken von `libpiper` in eine geschlossene kommerzielle Mobile-Binary löst GPL-3.0-Copyleft-Verpflichtungen aus, sofern keine Trennung über separate Prozesse bzw. IPC-Grenzen erfolgt.
* **`k2-fsa/sherpa-onnx`** steht unter der **Apache-2.0**-Lizenz, wodurch sich der C++-/ONNX-Runtime-Mobile-Core-Wrapper gut für kommerzielle Apps eignet. Wenn Ihre Stimme jedoch auf **`espeak-ng-data`** (`espeak-ng` steht unter **GPL-3.0**) oder auf GPL- bzw. CC-BY-NC-lizenzierten Voice-Checkpoints basiert, prüfen Sie vor einer kommerziellen Distribution unbedingt sowohl die Phonemizer-Lizenz als auch die Lizenz des jeweiligen Stimmmodells auf Hugging Face (`rhasspy/piper-voices`).

---

## ⚛️ 1. React Native / Expo Bindings-Audit (Expo SDK 57 / RN 0.86.3)

DressApp Mobile (`apps/mobile`) verwendet **Expo SDK `~57.0.20`** mit **React Native `0.86.3`** (New Architecture aktiviert). Da Sherpa-ONNX native C++- und ONNX-Runtime-Binaries bündelt, **kann es nicht in Expo Go ausgeführt werden** — jede React-Native-Integration erfordert einen **EAS Dev Client / `npx expo prebuild`** (nativer Binary-Rebuild).

### Wrapper-Vergleich (Ausrichtung auf `v1.13.x`)

| Paket | Maintainer | Architektur & Plattformen | Upstream-Ausrichtung auf `sherpa-onnx` | Status für DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | RN New Architecture **TurboModule** + integriertes **Expo-Config-Plugin** (`iOS`, `Android`) | Auf **`v1.12.x`** fixiert (z. B. `1.12.35`); **noch nicht auf `v1.13.x` aktualisiert** | **Empfohlener Hauptkandidat** für natives Mobile, sobald `v1.13.x` verfügbar ist (oder heute schon mit `v1.12.x` für Piper-VITS-Modelle nutzbar) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Expo/RN-Modul (`iOS`, `Android`, **Web WASM**), kombiniert mit `@siteed/audio-studio` | npm `v1.3.1` bündelt Upstream-Binaries von `v1.13.0` | **Von DressApp übernommen** (`1.3.1`); benötigt den in Abschnitt 4 beschriebenen `patch-package`-Fix |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Veraltete Bare-RN-Bridge (`iOS`, `Android`) | Liegt hinter `v1.13.x` zurück (zuletzt aktiv Jan. 2026; offene Expo-Asset-Bugs) | **Veraltet / nicht empfohlen** für DressApp |

### Expo-SDK-57-Muster (`expo-file-system` + Sherpa-ONNX-Wrapper)

Laden und entpacken Sie Stimmmodelle bei Bedarf in `FileSystem.documentDirectory` (bündeln Sie niemals große `.onnx`-Checkpoints direkt in der App-Binary):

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

## 🤖 2. Natives Android (Kotlin) — `sherpa-onnx v1.13.8`

Die Android-Artefakte von `k2-fsa/sherpa-onnx` werden über **JitPack** oder als vorkompilierte `.aar`-Archive über [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) bereitgestellt (optional mit statischer Verlinkung von `onnxruntime v1.28.2`).

### Gradle-Einrichtung (JitPack)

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

### Zentraler Kotlin-Wrapper (`kotlin-api/Tts.kt`)

In `v1.13.x` ist `OfflineTtsVitsModelConfig` in `OfflineTtsModelConfig` verschachtelt, das wiederum an `OfflineTtsConfig` übergeben wird. `OfflineTts` erwartet `(assetManager, config)` (übergeben Sie `assetManager = null`, wenn heruntergeladene Modelle aus Dateisystempfaden wie `context.filesDir` geladen werden, oder `context.assets` beim Laden aus APK-Assets):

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

## 🍏 3. Natives iOS (Swift) — `sherpa-onnx v1.13.8`

### Distributionsoptionen
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` liefert eine `Package.swift` im Stammverzeichnis aus (inklusive iOS-SPM-Target-/Beispiel-Korrekturen ab `v1.13.6+`), was eine direkte Integration in Xcode über *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`) ermöglicht.
2. **XCFramework (`./build-ios.sh`)**: Erstellen Sie universelle Slices lokal unter macOS und binden Sie `sherpa-onnx.xcframework` + `onnxruntime.xcframework` über einen C-Bridging-Header ein. *(Für die Archivierung für App Store Connect entfernen Sie Simulator-Slices wie `x86_64` / `arm64-simulator`, falls die Einbettung manuell erfolgt.)*

### Zentraler Swift-Wrapper (`SherpaOnnxOfflineTts`)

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

## 🧩 4. Ausgelieferte Mobile-Implementierung (DressApp)

Dieser Abschnitt dokumentiert, was `apps/mobile` heute tatsächlich ausführt, einschließlich der Probleme, die beim Testen auf einem physischen Android-Smartphone festgestellt wurden.

### Code-Übersicht
| Datei | Aufgabe |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Singleton-Dienst: lädt und entpackt Piper-Archive, initialisiert eine einzelne `OfflineTts`-Instanz, spricht, stoppt, löscht Stimmen; leitet Hebräisch und Japanisch an die Android-Systemstimme weiter |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | Schaltfläche **Antwort abspielen** / **Wiedergabe stoppen** bei Assistenten-Nachrichten |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Offline-Piper-TTS-Teststand** mit einem Chip pro Sprache (**Ich → Mehr → Entwickler- & Cache-Tools**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | `patch-package`-Fix, der bei jeder Installation angewendet wird (siehe unten) |

### Stimm-Routing
1. Voice-IDs, die mit `he` oder `ja` beginnen, werden von der Android-System-Engine über `expo-speech` (`Speech.speak`) gesprochen. Hebräisch nutzt die Stimme `he-il-x-heb-local`, die nach Gehör auf einem Testgerät ausgewählt wurde. Fehlt diese Stimme, fällt die App auf eine als männlich markierte Stimme und anschließend auf eine abgesenkte Tonhöhe (`0.8`) zurück.
2. Jede andere Voice-ID wird in `PIPER_VOICE_ARCHIVES` nachgeschlagen, einmalig von `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` heruntergeladen (ca. 25–64 MB), nach `documentDirectory/piper-voices/` entpackt und über eine einzige persistente `OfflineTts`-Instanz abgespielt.
3. Sind die Sprachdaten für Hebräisch oder Japanisch nicht auf dem Gerät installiert, zeigt die App einen Fehler an, der auf **Android-Einstellungen → System → Sprachen → Sprachausgabe (TTS)** verweist.

### Erkenntnisse (vor Stimmänderungen lesen)
* **Warum Hebräisch nicht über Piper läuft.** Das hebräische Community-Modell (`thewh1teagle/piper-he-noa`) deklariert in seiner `.onnx.json` `phoneme_type: "hebrew"`: Es wurde auf Phonemen eines separaten hebräischen Phonemizers trainiert, nicht auf `espeak-ng`. Sherpa-ONNX bietet nur `espeak-ng`, sodass das Modell falsche Eingaben erhielt und unverständliche Sprache erzeugte. Nur Modelle mit dem Phonem-Typ `espeak` sind sicher verwendbar.
* **Archivnamen müssen existieren.** Italienisch und Niederländisch verwiesen auf Archive, die nie veröffentlicht wurden (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Prüfen Sie vor dem Hinzufügen einer Stimme stets die Asset-Liste des `tts-models`-Releases.
* **`tokens.txt` benötigt LF-Zeilenenden.** Sherpa-ONNX liest die erste Zeile (das Leerzeichen-Token) fehlerhaft ein, wenn sie auf `\r\n` endet, registriert die Ziffer `3` doppelt und bricht die App mit `Duplicated token 3` ab. Schreiben Sie `tokens.txt` ausschließlich mit `\n`.
* **Der Kotlin-Wrapper von `@siteed/sherpa-onnx.rn@1.3.1` ist veraltet.** Seine native Bibliothek ist Sherpa-ONNX `v1.13.0`, das `OfflineTtsZipVoiceModelConfig` und `OfflineTtsSupertonicModelConfig` in `OfflineTtsModelConfig` erwartet; der `Tts.kt`-Datei des Wrappers fehlten beide Klassen, sodass der erste Synthese-Aufruf mit `ClassNotFoundException` abstürzte. Der Patch ergänzt beide Klassen und wird automatisch per `patch-package` (`postinstall` in `apps/mobile/package.json`) angewendet.
* **NDK-Version.** Der Android-Build verwendet `ndkVersion = "27.0.12077973"` in `apps/mobile/android/build.gradle`. In NDK `27.1.12297006` fehlte `libc.so`, was den CMake-Schritt von `react-native-worklets` zum Scheitern brachte.
* **Kein Expo Go.** Die App benötigt einen nativen Dev-Client-Build.
* **Clear Voices löscht jede heruntergeladene Stimme**, einschließlich manuell zum Testen kopierter Stimmen.

### Test-Checkliste
1. Installieren Sie den Debug-Build auf einem Android-Smartphone und öffnen Sie **Ich → Mehr → Entwickler- & Cache-Tools**.
2. Wählen Sie jeden Sprach-Chip aus und tippen Sie auf **Test Offline Piper TTS**. Piper-Sprachen werden bei der ersten Nutzung heruntergeladen, verwenden Sie daher WLAN.
3. Prüfen Sie bei Hebräisch und Japanisch, ob die Sprachdaten der Google Speech Services installiert sind.
4. Tippen Sie unter **Stylist** in jeder Sprache bei einer Assistenten-Nachricht auf **Antwort abspielen**.

---

## ⚠️ Wichtige Engineering-Checkliste für den Produktivbetrieb

* **Speicherverwaltung & Singletons**: Instanziieren Sie `OfflineTts` niemals pro Sprachausgabe neu. Das wiederholte Laden von `.onnx`-Graphen in den Arbeitsspeicher führt zu Android-OOM-Abbrüchen oder iOS-Jetsam-Terminierungen. Kapseln Sie `OfflineTts` immer in einer einzigen persistenten Singleton-Instanz.
* **Streaming & Wiedergabe mit geringer Latenz**: Die reguläre VITS-Synthese liefert PCM-Arrays für ganze Sätze; kombinieren Sie Satzgrenzen-Chunking mit **geteilten Piper-`v1.8.0`-Modellen** (`encoder.onnx` + `decoder.onnx`), wo `libpiper` eingesetzt wird, um die First-Audio-Latenz auf ca. 0,2 s zu reduzieren.
* **AV-Foundation-Anbindung (iOS)**: Überführen Sie generierte `[Float]`-PCM-Samples und `sampleRate` in einen `AVAudioPCMBuffer`, der auf einer `AVAudioEngine` / einem `AVAudioPlayerNode` für eine unterbrechungsfreie Wiedergabe eingeplant wird.
* **Asset-Downloads im Hintergrund**: Laden Sie Spracharchive (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) bei Bedarf über Background-Download-APIs (`expo-file-system`-Hintergrundaufgaben oder `react-native-background-downloader`) von einem CDN oder von Hugging Face (`rhasspy/piper-voices`), damit ein Wechsel der App in den Hintergrund durch das Betriebssystem mehrteilige Megabyte-Downloads nicht abbricht.
* **Stimmdateien:** `tokens.txt` muss `\n`-Zeilenenden verwenden, und jede Archiv-URL muss vor dem Hinzufügen zur App im `tts-models`-Release existieren.
* **Hardwarebeschleunigung (`v1.13.8`)**: `sherpa-onnx v1.13.8` enthält `onnxruntime v1.28.2` mit erweiterter NPU- und Delegate-Unterstützung (einschließlich Qualcomm QNN unter Android und CoreML-Optionen auf Apple Silicon), wobei `"cpu"` für phonemisierte VITS-Graphen die verlässlichste Baseline bleibt.
