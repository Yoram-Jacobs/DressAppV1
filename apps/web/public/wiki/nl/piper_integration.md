# Mobiele Integratiegids voor Piper TTS (Piper v1.8.0 & Sherpa-ONNX v1.13.8)

Deze gids beschrijft hoe je **Piper TTS (`v1.8.0`)** via **`OHF-Voice/piper1-gpl`** en **`Sherpa-ONNX` (`v1.13.8`)** integreert als een 100% offline, on-device tekst-naar-spraakoplossing (TTS) voor React Native (Expo SDK 57), Native Android (Kotlin) en Native iOS (Swift).

> **Versiebasislijn (december 2026)**
> - **Piper TTS-engine:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), uitgebracht op 4 september 2026; PyPI `piper-tts==1.8.0`).
> - **Sherpa-ONNX mobiele runtime:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), inclusief **`onnxruntime v1.28.2`**. *(Opmerking: `sherpa-onnx v2.0.x` werd ook geïntroduceerd in oktober–november 2026, terwijl mobiele ecosysteembindings gericht zijn op `v1.12.x`–`v1.13.x`.)*
>
> **DressApp zoals geleverd (december 2026):** `apps/mobile` gebruikt **`@siteed/sherpa-onnx.rn@1.3.1`**, waarin de native Sherpa-ONNX-runtime **`v1.13.0`** is gebundeld, laadt Piper-stemarchieven uit de release `tts-models` van `k2-fsa/sherpa-onnx` en spreekt **Hebreeuws en Japans uit met de Android-systeemstem** (`expo-speech`). Zie [4. Geleverde mobiele implementatie](#-4-geleverde-mobiele-implementatie-dressapp).

---

## 🏛️ Wat is nieuw in Piper `v1.8.0` & Architectuur

### Belangrijkste `v1.8.0`-upgrades
1. **Streaming met lage latentie voor gesplitste modellen (`libpiper`)**:
   - Modellen kunnen worden gesplitst in een encoder en decoder met:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     Dit levert `model.encoder.onnx` en `model.decoder.onnx` op (inclusief ondersteuning voor `fp16`-decoder met automatische `float16`-latente conversie).
   - Wanneer deze bestanden samen worden geplaatst, detecteert `libpiper` (`piper_create`) ze automatisch en voert overlappende chunked decodering uit die zich aanpast aan de gemeten decoderdoorvoer, waardoor de **tijd tot eerste audio daalt naar ~0,2 s** in plaats van te wachten op de synthese van de volledige zin.
2. **Fonemizer-upgrades & strikte validatie**:
   - **`HebrewPhonemizer`** (op Nakdimon gebaseerde verwerking van diakritische tekens/niqqud) toegevoegd in `piper.train.infer_torch`, naast een native **Thaise fonemizer (`TLTK`)** en een bijgewerkte gebundelde versie van `espeak-ng`.
   - Niet-ondersteunde foneemtypen geven nu een expliciete `ValueError` in plaats van stilzwijgend terug te vallen op verminkte `espeak-ng`-uitvoer.
3. **~3× snellere multi-threaded inferentie (`libpiper`)**:
   - Single-thread knelpunten van `onnxruntime` in `libpiper` zijn opgelost. Inferentie schaalt intra-op-threads nu automatisch naar performance-cores op Apple Silicon en elders naar de helft van de beschikbare hardware-threads (met een maximum van 4).
4. **C++- / platformfixes**:
   - De `libpiper` C++-CLI geporteerd, standaard spreker-ID's voor multi-speakerstemmen toegevoegd, crashes van de WAV-header bij lege tekst verholpen en de verpakking van Windows MSVC/MSYS2 DLL's verbeterd.

### Bijbehorende spraakbestanden (Voice Assets)
On-device spraaksynthese via Piper + Sherpa-ONNX vereist de volgende bestanden per stem (extern gehost en on-demand gedownload):
1. **Modelbestand (`*.onnx`, of gesplitst `*.encoder.onnx` + `*.decoder.onnx`)**: Gecompileerde VITS neurale netwerkgewichten.
2. **Configuratiebestand (`*.onnx.json`)**: Stemmetadata, foneemregels en spreker-ID's.
3. **Tokensbestand (`tokens.txt`)**: Koppelt fonemen/tekens aan integer-ID's die overeenkomen met de uitvoerwoordenboeklagen van het model.
4. **Lexiconbestand (`lexicon.txt`, optioneel afhankelijk van het model)**: Spatiegescheiden overschrijvingen van woorden naar fonemen.
5. **Gegevensmap van de fonemizer (`espeak-ng-data`)**: Gecompileerde taal-/foneemassets van `espeak-ng` (of Nakdimon-regels voor Hebreeuws).

#### Voorbeeldformaten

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

### Standaard stemmatrix voor 13 talen (DressApp)

DressApp koppelt de interfacetaal van de gebruiker automatisch aan de standaardstem bij registratie en bij het wisselen van taal. Elf talen gebruiken offline Piper-stemmen; Hebreeuws en Japans gebruiken de Android-systeemstem (zie [4. Geleverde mobiele implementatie](#-4-geleverde-mobiele-implementatie-dressapp)):

| Locale | Taal | Standaard stem-ID | Engine | Opmerkingen |
|---|---|---|---|---|
| `en` | Engels | `en_US-ryan-medium` | Piper (offline) | Ondersteunt ook `en_US-amy-low` (Vrouwelijk) |
| `he` | Hebreeuws (`עברית`) | `he_IL-hebrew-medium` | Android-systeemstem | Uitgesproken met `he-il-x-heb-local` via `expo-speech`; het Hebreeuwse Piper-model vereist een fonemizer die Sherpa-ONNX niet bevat |
| `ar` | Arabisch (`العربية`) | `ar_JO-kareem-low` | Piper (offline) | Jordaans Arabisch (`ar_JO`) |
| `es` | Spaans (`Español`) | `es_ES-carl-medium` | Piper (offline) | Downloadt archief `vits-piper-es_ES-davefx-medium` |
| `fr` | Frans (`Français`) | `fr_FR-siwis-medium` | Piper (offline) | Verving `fr_FR-gilles-low`, dat onnatuurlijk klonk |
| `de` | Duits (`Deutsch`) | `de_DE-thorsten-medium` | Piper (offline) | Standaard Duits met hoge helderheid |
| `it` | Italiaans (`Italiano`) | `it_IT-riccardo-medium` | Piper (offline) | Downloadt archief `vits-piper-it_IT-riccardo-x_low` |
| `pt` | Portugees (`Português`) | `pt_BR-faber-medium` | Piper (offline) | Braziliaans Portugees |
| `nl` | Nederlands (`Nederlands`) | `nl_NL-alex-medium` | Piper (offline) | Downloadt archief `vits-piper-nl_NL-alex-medium` |
| `ru` | Russisch (`Русский`) | `ru_RU-dmitri-medium` | Piper (offline) | Standaard Russisch |
| `zh` | Chinees (`中文`) | `zh_CN-huayan-medium` | Piper (offline) | Mandarijn Chinees |
| `ja` | Japans (`日本語`) | `ja_JP-koko-medium` | Android-systeemstem | Er is geen Sherpa-ONNX Piper-archief gepubliceerd voor Japans |
| `hi` | Hindi (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (offline) | Downloadt archief `vits-piper-hi_IN-rohan-medium` |

### ⚖️ Licentiegrenzen (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** valt onder de **GPL-3.0**-licentie. Het rechtstreeks linken van `libpiper` in een closed-source commerciële mobiele binary brengt GPL-3.0 copyleft-verplichtingen met zich mee, tenzij geïsoleerd via afzonderlijke proces-/IPC-grenzen.
* **`k2-fsa/sherpa-onnx`** valt onder de **Apache-2.0**-licentie, waardoor de kern-C++/ONNX Runtime Mobile-wrapper geschikt is voor commerciële apps. Als je stem echter afhankelijk is van **`espeak-ng-data`** (`espeak-ng` is **GPL-3.0**) of GPL/CC-BY-NC-stemcheckpoints, controleer dan vóór commerciële distributie zowel de fonemizer- als de afzonderlijke stemmodellicenties op Hugging Face (`rhasspy/piper-voices`).

---

## ⚛️ 1. Audit van React Native / Expo-bindings (Expo SDK 57 / RN 0.86.3)

DressApp Mobile (`apps/mobile`) draait op **Expo SDK `~57.0.20`** met **React Native `0.86.3`** (New Architecture ingeschakeld). Omdat Sherpa-ONNX native C++- / ONNX Runtime-binaries bundelt, **kan het niet draaien binnen Expo Go** — elke React Native-integratie vereist **EAS Dev Client / `npx expo prebuild`** (herbouwen van native binaries).

### Wrapper-vergelijking (`v1.13.x`-afstemming)

| Pakket | Beheerder | Architectuur & Platforms | Upstream `sherpa-onnx`-afstemming | Status voor DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | RN New Architecture **TurboModule** + ingebouwde **Expo config plugin** (`iOS`, `Android`) | Vastgezet op **`v1.12.x`** (bijv. `1.12.35`); **nog niet bijgewerkt naar `v1.13.x`** | **Aanbevolen primaire kandidaat** voor native mobiel zodra `v1.13.x` verschijnt (of vandaag al bruikbaar op `v1.12.x` voor Piper VITS-modellen) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Expo/RN-module (`iOS`, `Android`, **Web WASM**), werkt samen met `@siteed/audio-studio` | npm `v1.3.1` bundelt upstream `v1.13.0`-binaries | **Overgenomen door DressApp** (`1.3.1`); vereist de `patch-package`-fix beschreven in sectie 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Verouderde bare RN-bridge (`iOS`, `Android`) | Loopt achter op `v1.13.x` (laatst actief jan 2026; openstaande Expo asset-bugs) | **Verouderd / Niet aanbevolen** voor DressApp |

### Expo SDK 57-patroon (`expo-file-system` + Sherpa-ONNX-wrapper)

Download en pak stemmodellen on-demand uit naar `FileSystem.documentDirectory` (bundel nooit grote `.onnx`-checkpoints in de binary zelf):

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

De Android-artefacten van `k2-fsa/sherpa-onnx` worden gedistribueerd via **JitPack** of vooraf gebouwde `.aar`-archieven vanaf [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (met optionele statische koppeling van `onnxruntime v1.28.2`).

### Gradle-configuratie (JitPack)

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

### Kern-Kotlin-wrapper (`kotlin-api/Tts.kt`)

In `v1.13.x` is `OfflineTtsVitsModelConfig` genest binnen `OfflineTtsModelConfig`, dat wordt doorgegeven aan `OfflineTtsConfig`, en `OfflineTts` accepteert `(assetManager, config)` (`assetManager = null` bij het laden van gedownloade modellen vanaf bestandssysteempaden zoals `context.filesDir`, of `context.assets` bij het laden vanuit APK-assets):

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

### Distributieopties
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` levert een root `Package.swift` (met SPM iOS-target-/voorbeeldfixes inbegrepen in `v1.13.6+`), waardoor directe integratie mogelijk is via Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: Bouw universele slices lokaal op macOS en sluit `sherpa-onnx.xcframework` + `onnxruntime.xcframework` in met een C bridging header. *(Strip voor App Store Connect-archivering de simulator-slices `x86_64` / `arm64-simulator` bij handmatige insluiting.)*

### Kern-Swift-wrapper (`SherpaOnnxOfflineTts`)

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

## 🧩 4. Geleverde mobiele implementatie (DressApp)

Deze sectie beschrijft wat `apps/mobile` momenteel daadwerkelijk doet, inclusief de problemen die zijn gevonden tijdens het testen op een fysieke Android-telefoon.

### Codekaart
| Bestand | Rol |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Singleton-service: downloadt en pakt Piper-archieven uit, initialiseert één `OfflineTts`, spreekt uit, stopt, wist stemmen; leidt Hebreeuws en Japans om naar de Android-systeemstem |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | Knop **Play reply** / **Stop speaking** op assistentberichten |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Offline Piper TTS Test Bench** met één chip per taal (**Me → More → Developer & Cache Tools**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | `patch-package`-fix die bij elke installatie wordt toegepast (zie hieronder) |

### Stemroutering
1. Stem-ID's die beginnen met `he` of `ja` worden uitgesproken door de Android-systeemengine via `expo-speech` (`Speech.speak`). Hebreeuws gebruikt de stem `he-il-x-heb-local`, op het gehoor geselecteerd op een testtelefoon. Als die stem ontbreekt, valt de app terug op een stem met het label mannelijk en daarna op een verlaagde toonhoogte (`0.8`).
2. Elke andere stem-ID wordt opgezocht in `PIPER_VOICE_ARCHIVES`, eenmalig gedownload van `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (ongeveer 25–64 MB), uitgepakt naar `documentDirectory/piper-voices/` en afgespeeld via één persistente `OfflineTts`-instantie.
3. Als de Hebreeuwse of Japanse spraakgegevens niet op de telefoon zijn geïnstalleerd, toont de app een foutmelding die verwijst naar **Android Settings → System → Languages → Text-to-speech output**.

### Geleerde lessen (lees dit voordat je stemmen wijzigt)
* **Waarom Hebreeuws geen Piper gebruikt.** Het Hebreeuwse communitymodel (`thewh1teagle/piper-he-noa`) vermeldt `phoneme_type: "hebrew"` in zijn `.onnx.json`: het is getraind op fonemen van een aparte Hebreeuwse fonemizer, niet op `espeak-ng`. Sherpa-ONNX biedt alleen `espeak-ng`, waardoor het model de verkeerde invoer ontving en onverstaanbare spraak produceerde. Alleen modellen met het foneemtype `espeak` zijn veilig te gebruiken.
* **Archiefnamen moeten bestaan.** Italiaans en Nederlands verwezen naar archieven die nooit zijn gepubliceerd (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Controleer altijd de assetlijst van de `tts-models`-release voordat je een stem toevoegt.
* **`tokens.txt` vereist LF-regeleinden.** Sherpa-ONNX leest de eerste regel (het spatietoken) onjuist wanneer deze eindigt op `\r\n`, registreert het cijfer `3` twee keer en breekt de app af met `Duplicated token 3`. Schrijf `tokens.txt` uitsluitend met `\n`.
* **De Kotlin-wrapper van `@siteed/sherpa-onnx.rn@1.3.1` is verouderd.** De native bibliotheek is Sherpa-ONNX `v1.13.0`, die `OfflineTtsZipVoiceModelConfig` en `OfflineTtsSupertonicModelConfig` verwacht op `OfflineTtsModelConfig`; deze ontbraken in `Tts.kt` van de wrapper, waardoor de eerste synthese-aanroep crashte met `ClassNotFoundException`. De patch voegt beide klassen toe en wordt automatisch toegepast door `patch-package` (`postinstall` in `apps/mobile/package.json`).
* **NDK-versie.** De Android-build gebruikt `ndkVersion = "27.0.12077973"` in `apps/mobile/android/build.gradle`. NDK `27.1.12297006` miste `libc.so`, wat de CMake-stap van `react-native-worklets` brak.
* **Geen Expo Go.** De app vereist een native Dev Client-build.
* **Clear Voices verwijdert elke gedownloade stem**, inclusief stemmen die handmatig tijdens het testen zijn gekopieerd.

### Testchecklist
1. Installeer de debug-build op een Android-telefoon en open **Me → More → Developer & Cache Tools**.
2. Kies elke taalchip en tik op **Test Offline Piper TTS**. Piper-talen worden bij het eerste gebruik gedownload, dus gebruik wifi.
3. Controleer voor Hebreeuws en Japans of de spraakgegevens van Google Speech Services zijn geïnstalleerd.
4. Tik in **Stylist** op **Play reply** bij een assistentbericht in elke taal.

---

## ⚠️ Essentiële technische checklist voor productie

* **Geheugenbeheer & Singletons**: Instantieer `OfflineTts` nooit bij elke afzonderlijke spraakaanroep. Het herhaaldelijk laden van `.onnx`-grafen in het RAM veroorzaakt OOM-kills op Android of Jetsam-beëindiging op iOS. Verpak `OfflineTts` altijd in één persistente Singleton-instantie.
* **Streaming & afspelen met lage latentie**: Standaard VITS-synthese levert PCM-arrays voor volledige zinnen op; combineer opsplitsing op zinsgrenzen met **Piper `v1.8.0` gesplitste modellen** (`encoder.onnx` + `decoder.onnx`) waar `libpiper` wordt gebruikt, waardoor de latentie tot het eerste geluid wordt teruggebracht tot ~0,2 s.
* **AV Foundation-binding (iOS)**: Wijs gegenereerde `[Float]` PCM-samples en `sampleRate` toe aan een `AVAudioPCMBuffer` die wordt ingepland op een `AVAudioEngine` / `AVAudioPlayerNode` voor naadloos afspelen zonder haperingen.
* **Achtergronddownloads van assets**: Haal spraakarchieven (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) on-demand op vanaf een CDN of Hugging Face (`rhasspy/piper-voices`) met behulp van API's voor achtergronddownloads (achtergrondtaken van `expo-file-system` of `react-native-background-downloader`), zodat onderbreking van de app door het OS downloads van meerdere megabytes niet afbreekt.
* **Spraakbestanden:** `tokens.txt` moet `\n`-regeleinden gebruiken en elke archief-URL moet bestaan in de `tts-models`-release voordat deze aan de app wordt toegevoegd.
* **Hardwareversnelling (`v1.13.8`)**: `sherpa-onnx v1.13.8` bundelt `onnxruntime v1.28.2` met uitgebreide NPU-/delegate-ondersteuning (waaronder Qualcomm QNN op Android en CoreML-opties op Apple Silicon), hoewel `"cpu"` de meest voorspelbare basislijn blijft voor gefonemiseerde VITS-grafen.
