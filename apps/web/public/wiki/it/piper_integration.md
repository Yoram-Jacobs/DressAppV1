# Guida all'integrazione mobile di Piper TTS (Piper v1.8.0 e Sherpa-ONNX v1.13.8)

Questa guida spiega come integrare **Piper TTS (`v1.8.0`)** tramite **`OHF-Voice/piper1-gpl`** e **`Sherpa-ONNX` (`v1.13.8`)** come soluzione di sintesi vocale (TTS) 100% offline e su dispositivo su React Native (Expo SDK 57), Android nativo (Kotlin) e iOS nativo (Swift).

> **Baseline delle versioni (dicembre 2026)**
> - **Motore Piper TTS:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), rilasciato il 4 settembre 2026; PyPI `piper-tts==1.8.0`).
> - **Runtime mobile Sherpa-ONNX:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), che include **`onnxruntime v1.28.2`**. *(Nota: `sherpa-onnx v2.0.x` è stato introdotto anche tra ottobre e novembre 2026, mentre i binding dell'ecosistema mobile puntano a `v1.12.x`–`v1.13.x`.)*
>
> **DressApp come distribuito (dicembre 2026):** `apps/mobile` utilizza **`@siteed/sherpa-onnx.rn@1.3.1`**, che include il runtime nativo Sherpa-ONNX **`v1.13.0`**, scarica gli archivi vocali Piper dalla release `tts-models` di `k2-fsa/sherpa-onnx` e pronuncia **ebraico e giapponese con la voce di sistema Android** (`expo-speech`). Vedi [4. Implementazione mobile distribuita](#-4-implementazione-mobile-distribuita-dressapp).

---

## 🏛️ Novità di Piper `v1.8.0` e architettura

### Aggiornamenti principali della `v1.8.0`
1. **Streaming a bassa latenza per modelli suddivisi (`libpiper`)**:
   - I modelli possono essere suddivisi in encoder e decoder utilizzando:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     Questo comando genera `model.encoder.onnx` e `model.decoder.onnx` (incluso il supporto al decoder `fp16` con conversione automatica dei latenti `float16`).
   - Quando vengono posizionati insieme, `libpiper` (`piper_create`) li rileva automaticamente ed esegue una decodifica a blocchi sovrapposti adattata al throughput misurato del decoder, riducendo il **tempo al primo audio a ~0,2 s** invece di attendere la sintesi dell'intera frase.
2. **Aggiornamenti del fonemizzatore e validazione rigorosa**:
   - Aggiunto **`HebrewPhonemizer`** (gestione di segni diacritici/niqqud basata su Nakdimon) in `piper.train.infer_torch` e un **fonemizzatore nativo per il thailandese (`TLTK`)**, insieme a una versione aggiornata e integrata di `espeak-ng`.
   - I tipi di fonemi non supportati ora generano un `ValueError` esplicito anziché ripiegare silenziosamente su un output `espeak-ng` corrotto.
3. **Inferenza multi-thread ~3× più veloce (`libpiper`)**:
   - Risolti i colli di bottiglia single-thread di `onnxruntime` in `libpiper`. L'inferenza ora scala automaticamente i thread intra-op ai core ad alte prestazioni su Apple Silicon e alla metà dei thread hardware disponibili altrove (con un limite massimo di 4).
4. **Correzioni C++ e di piattaforma**:
   - Porting della CLI C++ di `libpiper`, aggiunta degli ID parlatore predefiniti per voci multi-parlatore, correzione dei crash dell'intestazione WAV su testo vuoto e miglioramento del packaging DLL per Windows MSVC/MSYS2.

### Risorse vocali di supporto
La sintesi vocale su dispositivo tramite Piper + Sherpa-ONNX richiede le seguenti risorse per ciascuna voce (ospitate in remoto e scaricate su richiesta):
1. **File modello (`*.onnx`, oppure suddivisi `*.encoder.onnx` + `*.decoder.onnx`)**: Pesi compilati della rete neurale VITS.
2. **File di configurazione (`*.onnx.json`)**: Metadati della voce, regole fonemiche e ID parlatore.
3. **File dei token (`tokens.txt`)**: Mappa fonemi/caratteri a ID interi corrispondenti ai livelli del dizionario di output del modello.
4. **File lessico (`lexicon.txt`, facoltativo a seconda del modello)**: Override parola-fonema separati da spazi.
5. **Directory dati del fonemizzatore (`espeak-ng-data`)**: Risorse compilate per lingua/fonemi da `espeak-ng` (o regole Nakdimon per l'ebraico).

#### Formati di esempio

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

### Matrice delle voci predefinite per 13 lingue (DressApp)

DressApp associa automaticamente la lingua dell'interfaccia utente alla rispettiva voce predefinita al momento della registrazione e del cambio lingua. Undici lingue utilizzano voci Piper offline; ebraico e giapponese utilizzano la voce di sistema Android (vedi [4. Implementazione mobile distribuita](#-4-implementazione-mobile-distribuita-dressapp)):

| Locale | Lingua | ID voce predefinito | Motore | Note |
|---|---|---|---|---|
| `en` | Inglese (`English`) | `en_US-ryan-medium` | Piper (offline) | Supporta anche `en_US-amy-low` (voce femminile) |
| `he` | Ebraico (`עברית`) | `he_IL-hebrew-medium` | Voce di sistema Android | Pronunciato con `he-il-x-heb-local` tramite `expo-speech`; il modello Piper ebraico richiede un fonemizzatore che Sherpa-ONNX non include |
| `ar` | Arabo (`العربية`) | `ar_JO-kareem-low` | Piper (offline) | Arabo giordano (`ar_JO`) |
| `es` | Spagnolo (`Español`) | `es_ES-carl-medium` | Piper (offline) | Scarica l'archivio `vits-piper-es_ES-davefx-medium` |
| `fr` | Francese (`Français`) | `fr_FR-siwis-medium` | Piper (offline) | Ha sostituito `fr_FR-gilles-low`, che risultava innaturale |
| `de` | Tedesco (`Deutsch`) | `de_DE-thorsten-medium` | Piper (offline) | Tedesco standard ad alta chiarezza |
| `it` | Italiano (`Italiano`) | `it_IT-riccardo-medium` | Piper (offline) | Scarica l'archivio `vits-piper-it_IT-riccardo-x_low` |
| `pt` | Portoghese (`Português`) | `pt_BR-faber-medium` | Piper (offline) | Portoghese brasiliano |
| `nl` | Olandese (`Nederlands`) | `nl_NL-alex-medium` | Piper (offline) | Scarica l'archivio `vits-piper-nl_NL-alex-medium` |
| `ru` | Russo (`Русский`) | `ru_RU-dmitri-medium` | Piper (offline) | Russo standard |
| `zh` | Cinese (`中文`) | `zh_CN-huayan-medium` | Piper (offline) | Cinese mandarino |
| `ja` | Giapponese (`日本語`) | `ja_JP-koko-medium` | Voce di sistema Android | Non è pubblicato alcun archivio Piper Sherpa-ONNX per il giapponese |
| `hi` | Hindi (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (offline) | Scarica l'archivio `vits-piper-hi_IN-rohan-medium` |

### ⚖️ Limiti di licenza (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** è concesso in licenza **GPL-3.0**. Il collegamento diretto di `libpiper` in un binario mobile commerciale a sorgente chiuso attiva obblighi di copyleft GPL-3.0, a meno che non sia isolato tramite un processo separato o confini IPC.
* **`k2-fsa/sherpa-onnx`** è concesso in licenza **Apache-2.0**, rendendo il suo wrapper principale C++/ONNX Runtime Mobile adatto alle app commerciali. Tuttavia, se la voce si basa su **`espeak-ng-data`** (`espeak-ng` è **GPL-3.0**) o su checkpoint vocali GPL/CC-BY-NC, verifica sia la licenza del fonemizzatore sia quella dei singoli modelli vocali su Hugging Face (`rhasspy/piper-voices`) prima della distribuzione commerciale.

---

## ⚛️ 1. Analisi dei binding React Native / Expo (Expo SDK 57 / RN 0.86.3)

DressApp Mobile (`apps/mobile`) utilizza **Expo SDK `~57.0.20`** con **React Native `0.86.3`** (Nuova Architettura abilitata). Poiché Sherpa-ONNX include binari nativi C++ / ONNX Runtime, **non può essere eseguito all'interno di Expo Go** — qualsiasi integrazione React Native richiede **EAS Dev Client / `npx expo prebuild`** (ricompilazione del binario nativo).

### Confronto tra wrapper (allineamento `v1.13.x`)

| Pacchetto | Manutentore | Architettura e piattaforme | Allineamento `sherpa-onnx` upstream | Stato per DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | **TurboModule** Nuova Architettura RN + **plugin di config Expo** integrato (`iOS`, `Android`) | Fissato su **`v1.12.x`** (es. `1.12.35`); **non ancora aggiornato a `v1.13.x`** | **Candidato principale consigliato** per il mobile nativo non appena arriverà `v1.13.x` (o utilizzabile già oggi su `v1.12.x` per i modelli VITS Piper) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Modulo Expo/RN (`iOS`, `Android`, **Web WASM**), abbinato a `@siteed/audio-studio` | npm `v1.3.1` include i binari upstream `v1.13.0` | **Adottato da DressApp** (`1.3.1`); richiede la correzione `patch-package` descritta nella sezione 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Bridge RN bare legacy (`iOS`, `Android`) | Indietro rispetto a `v1.13.x` (ultima attività gennaio 2026; bug aperti sugli asset Expo) | **Deprecato / Sconsigliato** per DressApp |

### Pattern Expo SDK 57 (`expo-file-system` + wrapper Sherpa-ONNX)

Scarica ed estrai i modelli vocali su richiesta in `FileSystem.documentDirectory` (non includere mai checkpoint `.onnx` di grandi dimensioni nel binario):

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

## 🤖 2. Android nativo (Kotlin) — `sherpa-onnx v1.13.8`

Gli artefatti Android di `k2-fsa/sherpa-onnx` sono distribuiti tramite **JitPack** o archivi `.aar` precompilati da [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (con collegamento statico opzionale di `onnxruntime v1.28.2`).

### Configurazione Gradle (JitPack)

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

### Wrapper Kotlin principale (`kotlin-api/Tts.kt`)

Nella `v1.13.x`, `OfflineTtsVitsModelConfig` è annidato in `OfflineTtsModelConfig`, che viene passato a `OfflineTtsConfig`, mentre `OfflineTts` accetta `(assetManager, config)` (`assetManager = null` quando si caricano modelli scaricati da percorsi del filesystem come `context.filesDir`, oppure `context.assets` quando si caricano dagli asset dell'APK):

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

## 🍏 3. iOS nativo (Swift) — `sherpa-onnx v1.13.8`

### Opzioni di distribuzione
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` include un file `Package.swift` nella root (con correzioni per target ed esempi iOS SPM incluse dalla `v1.13.6+`), consentendo l'integrazione diretta tramite Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: Compila slice universali localmente da macOS e integra `sherpa-onnx.xcframework` + `onnxruntime.xcframework` con un bridging header C. *(Per l'archiviazione su App Store Connect, rimuovi le slice del simulatore `x86_64` / `arm64-simulator` se li integri manualmente.)*

### Wrapper Swift principale (`SherpaOnnxOfflineTts`)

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

## 🧩 4. Implementazione mobile distribuita (DressApp)

Questa sezione documenta ciò che `apps/mobile` fa effettivamente oggi, inclusi i problemi riscontrati durante i test su un telefono Android fisico.

### Mappa del codice
| File | Ruolo |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Servizio Singleton: scarica ed estrae gli archivi Piper, inizializza un'istanza di `OfflineTts`, parla, ferma e cancella le voci; instrada ebraico e giapponese alla voce di sistema Android |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | Pulsante **Riproduci risposta** / **Interrompi riproduzione** sui messaggi dell'assistente |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Banco di prova Piper TTS offline** con un chip per lingua (**Io → Altro → Strumenti sviluppatore e cache**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | Correzione `patch-package` applicata a ogni installazione (vedi sotto) |

### Instradamento delle voci
1. Gli ID voce che iniziano con `he` o `ja` vengono pronunciati dal motore di sistema Android tramite `expo-speech` (`Speech.speak`). L'ebraico utilizza la voce `he-il-x-heb-local`, selezionata ad orecchio su un telefono di prova. Se tale voce manca, l'app ripiega su una voce etichettata come maschile, quindi su un tono più basso (`0.8`).
2. Ogni altro ID voce viene cercato in `PIPER_VOICE_ARCHIVES`, scaricato una sola volta da `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (circa 25–64 MB), estratto in `documentDirectory/piper-voices/` e riprodotto tramite una singola istanza persistente di `OfflineTts`.
3. Se i dati vocali per ebraico o giapponese non sono installati sul telefono, l'app mostra un errore che rimanda a **Impostazioni Android → Sistema → Lingue → Sintesi vocale**.

### Lezioni apprese (leggere prima di cambiare voci)
* **Perché l'ebraico non usa Piper.** Il modello ebraico della community (`thewh1teagle/piper-he-noa`) dichiara `phoneme_type: "hebrew"` nel suo `.onnx.json`: è stato addestrato sui fonemi di un fonemizzatore ebraico separato, non su `espeak-ng`. Sherpa-ONNX offre solo `espeak-ng`, quindi il modello riceveva un input errato e produceva un parlato poco chiaro. Solo i modelli con tipo di fonema `espeak` sono sicuri da usare.
* **I nomi degli archivi devono esistere.** Italiano e olandese puntavano ad archivi mai pubblicati (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Controlla sempre l'elenco degli asset della release `tts-models` prima di aggiungere una voce.
* **`tokens.txt` richiede fine riga LF.** Sherpa-ONNX legge in modo errato la prima riga (il token spazio) quando termina con `\r\n`, registra due volte la cifra `3` e interrompe l'app con `Duplicated token 3`. Scrivi `tokens.txt` solo con `\n`.
* **Il wrapper Kotlin di `@siteed/sherpa-onnx.rn@1.3.1` è obsoleto.** La sua libreria nativa è Sherpa-ONNX `v1.13.0`, che si aspetta `OfflineTtsZipVoiceModelConfig` e `OfflineTtsSupertonicModelConfig` in `OfflineTtsModelConfig`; il file `Tts.kt` del wrapper ne era privo, quindi la prima chiamata di sintesi si bloccava con `ClassNotFoundException`. La patch aggiunge entrambe le classi e viene applicata automaticamente da `patch-package` (`postinstall` in `apps/mobile/package.json`).
* **Versione NDK.** La build Android usa `ndkVersion = "27.0.12077973"` in `apps/mobile/android/build.gradle`. L'NDK `27.1.12297006` era privo di `libc.so`, causando il fallimento del passaggio CMake di `react-native-worklets`.
* **Niente Expo Go.** L'app richiede una build nativa Dev Client.
* **Cancella voci elimina ogni voce scaricata**, inclusa qualsiasi voce copiata manualmente durante i test.

### Checklist di test
1. Installa la build di debug su un telefono Android e apri **Io → Altro → Strumenti sviluppatore e cache**.
2. Seleziona ciascun chip di lingua e tocca **Testa Piper TTS offline**. Le lingue Piper vengono scaricate al primo utilizzo, quindi usa il Wi-Fi.
3. Per ebraico e giapponese, verifica che i dati vocali dei Servizi vocali di Google siano installati.
4. In **Stilista**, tocca **Riproduci risposta** su un messaggio dell'assistente in ciascuna lingua.

---

## ⚠️ Checklist ingegneristica essenziale per la produzione

* **Gestione della memoria e Singleton**: Non istanziare mai `OfflineTts` a ogni chiamata vocale. Il caricamento ripetuto di grafi `.onnx` in RAM provoca terminazioni OOM su Android o kill Jetsam su iOS. Incapsula sempre `OfflineTts` in una singola istanza Singleton persistente.
* **Streaming e riproduzione a bassa latenza**: La sintesi VITS standard produce array PCM per l'intera frase; combina la suddivisione ai confini di frase con i **modelli suddivisi di Piper `v1.8.0`** (`encoder.onnx` + `decoder.onnx`) dove viene usato `libpiper`, riducendo la latenza del primo audio a ~0,2 s.
* **Binding AV Foundation (iOS)**: Mappa i campioni PCM `[Float]` generati e `sampleRate` in un `AVAudioPCMBuffer` schedulato su un `AVAudioEngine` / `AVAudioPlayerNode` per una riproduzione senza interruzioni.
* **Download delle risorse in background**: Scarica gli archivi vocali (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) su richiesta da una CDN o da Hugging Face (`rhasspy/piper-voices`) tramite API di download in background (task in background di `expo-file-system` o `react-native-background-downloader`) affinché la sospensione dell'app da parte del sistema operativo non interrompa download di diversi megabyte.
* **File vocali:** `tokens.txt` deve usare fine riga `\n` e qualsiasi URL di archivio deve esistere nella release `tts-models` prima di essere aggiunto all'app.
* **Accelerazione hardware (`v1.13.8`)**: `sherpa-onnx v1.13.8` include `onnxruntime v1.28.2` con supporto esteso a NPU e delegate (inclusi Qualcomm QNN su Android e opzioni CoreML su Apple Silicon), anche se `"cpu"` rimane la baseline più prevedibile per i grafi fonemizzati VITS.
