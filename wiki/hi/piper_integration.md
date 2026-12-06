# Piper TTS मोबाइल एकीकरण गाइड (Piper v1.8.0 और Sherpa-ONNX v1.13.8)

यह गाइड बताता है कि React Native (Expo SDK 57), नेटिव Android (Kotlin), और नेटिव iOS (Swift) में 100% ऑफ़लाइन, ऑन-डिवाइस टेक्स्ट-टू-स्पीच (TTS) समाधान के रूप में **`OHF-Voice/piper1-gpl`** और **`Sherpa-ONNX` (`v1.13.8`)** के माध्यम से **Piper TTS (`v1.8.0`)** को कैसे एकीकृत किया जाए।

> **संस्करण आधाररेखा (दिसंबर 2026)**
> - **Piper TTS इंजन:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), 4 सितंबर 2026 को रिलीज़; PyPI `piper-tts==1.8.0`)।
> - **Sherpa-ONNX मोबाइल रनटाइम:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), जिसमें **`onnxruntime v1.28.2`** बंडल किया गया है। *(नोट: `sherpa-onnx v2.0.x` भी अक्टूबर–नवंबर 2026 में पेश किया गया था, जबकि मोबाइल इकोसिस्टम बाइंडिंग्स मुख्यतः `v1.12.x`–`v1.13.x` को लक्षित करती हैं।)*
>
> **शिप्ड किया गया DressApp (दिसंबर 2026):** `apps/mobile` **`@siteed/sherpa-onnx.rn@1.3.1`** का उपयोग करता है, जो Sherpa-ONNX नेटिव रनटाइम **`v1.13.0`** को बंडल करता है, `k2-fsa/sherpa-onnx` के `tts-models` रिलीज़ से Piper वॉइस आर्काइव लोड करता है, और **हिब्रू तथा जापानी को Android सिस्टम वॉइस** (`expo-speech`) से बोलता है। देखें [4. शिप्ड मोबाइल कार्यान्वयन (DressApp)](#-4-शिप्ड-मोबाइल-कार्यान्वयन-dressapp)।

---

## 🏛️ Piper `v1.8.0` में नया क्या है और आर्किटेक्चर

### मुख्य `v1.8.0` अपग्रेड
1. **स्प्लिट मॉडल्स के लिए लो-लेटेंसी स्ट्रीमिंग (`libpiper`)**:
   - मॉडल्स को निम्नलिखित कमांड का उपयोग करके एनकोडर और डिकोडर में विभाजित किया जा सकता है:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     यह `model.encoder.onnx` और `model.decoder.onnx` आउटपुट करता है (जिसमें स्वचालित `float16` लेटेंट रूपांतरण के साथ `fp16` डिकोडर समर्थन शामिल है)।
   - जब दोनों फ़ाइलों को एक साथ रखा जाता है, तो `libpiper` (`piper_create`) स्वचालित रूप से उनका पता लगा लेता है और मापे गए डिकोडर थ्रूपुट के अनुरूप ओवरलैपिंग चंक्ड डिकोडिंग चलाता है। इससे पूरे वाक्य के संश्लेषण की प्रतीक्षा करने के बजाय **पहले ऑडियो आउटपुट का समय (time-to-first-audio) घटकर ~0.2 सेकंड** हो जाता है।
2. **फ़ोनेमाइज़र अपग्रेड और सख्त सत्यापन**:
   - `piper.train.infer_torch` में **`HebrewPhonemizer`** (Nakdimon-आधारित डायाक्रिटिक्स/निकुद हैंडलिंग) और एक नेटिव **थाई फ़ोनेमाइज़र (`TLTK`)** जोड़ा गया है, साथ ही बंडल किए गए `espeak-ng` को भी अपडेट किया गया है।
   - असमर्थित फ़ोनीम प्रकारों पर अब चुपचाप दूषित `espeak-ng` आउटपुट पर फ़ॉलबैक करने के बजाय स्पष्ट रूप से `ValueError` उठाया जाता है।
3. **~3× तेज़ मल्टी-थ्रेडेड इंफरेंस (`libpiper`)**:
   - `libpiper` में सिंगल-थ्रेड `onnxruntime` की बाधाओं को ठीक किया गया है। अब इंफरेंस स्वचालित रूप से Apple Silicon पर परफ़ॉर्मेंस कोर की संख्या और अन्य प्लेटफ़ॉर्म पर उपलब्ध हार्डवेयर थ्रेड्स की आधी संख्या (अधिकतम 4 तक सीमित) के अनुसार intra-op थ्रेड्स को स्केल करता है।
4. **C++ / प्लेटफ़ॉर्म सुधार**:
   - `libpiper` C++ CLI को पोर्ट किया गया, मल्टी-स्पीकर आवाज़ों के लिए डिफ़ॉल्ट स्पीकर ID जोड़ी गई, खाली टेक्स्ट पर WAV हेडर क्रैश को ठीक किया गया, और Windows MSVC/MSYS2 DLL पैकेजिंग में सुधार किया गया।

### सहायक वॉइस एसेट्स
Piper + Sherpa-ONNX के माध्यम से ऑन-डिवाइस वाक् संश्लेषण के लिए प्रत्येक आवाज़ हेतु निम्नलिखित एसेट्स की आवश्यकता होती है (जिन्हें रिमोट सर्वर पर होस्ट कर मांग के अनुसार डाउनलोड किया जाता है):
1. **मॉडल फ़ाइल (`*.onnx`, या विभाजित `*.encoder.onnx` + `*.decoder.onnx`)**: संकलित VITS न्यूरल नेटवर्क वेट्स।
2. **कॉन्फ़िगरेशन फ़ाइल (`*.onnx.json`)**: वॉइस मेटाडेटा, फ़ोनीम नियम और स्पीकर ID।
3. **टोकन फ़ाइल (`tokens.txt`)**: फ़ोनीम/अक्षरों को मॉडल की आउटपुट डिक्शनरी परतों से मेल खाने वाली पूर्णांक ID में मैप करती है।
4. **लेक्सिकॉन फ़ाइल (`lexicon.txt`, मॉडल के अनुसार वैकल्पिक)**: स्पेस-सेपरेटेड शब्द-से-फ़ोनीम ओवरराइड मैपिंग।
5. **फ़ोनेमाइज़र डेटा डायरेक्टरी (`espeak-ng-data`)**: `espeak-ng` से संकलित भाषा/फ़ोनीम एसेट्स (या हिब्रू के लिए Nakdimon नियम)।

#### उदाहरण प्रारूप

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

### 13-भाषा डिफ़ॉल्ट वॉइस मैट्रिक्स (DressApp)

DressApp पंजीकरण और भाषा बदलने पर उपयोगकर्ता की इंटरफ़ेस भाषा को स्वचालित रूप से उसकी डिफ़ॉल्ट आवाज़ से मैप करता है। ग्यारह भाषाएँ ऑफ़लाइन Piper आवाज़ों का उपयोग करती हैं; हिब्रू और जापानी Android सिस्टम वॉइस का उपयोग करती हैं (देखें [4. शिप्ड मोबाइल कार्यान्वयन (DressApp)](#-4-शिप्ड-मोबाइल-कार्यान्वयन-dressapp)):

| लोकेल | भाषा | डिफ़ॉल्ट वॉइस ID | इंजन | टिप्पणियाँ |
|---|---|---|---|---|
| `en` | अंग्रेज़ी (English) | `en_US-ryan-medium` | Piper (ऑफ़लाइन) | `en_US-amy-low` (महिला आवाज़) को भी सपोर्ट करता है |
| `he` | हिब्रू (`עברית`) | `he_IL-hebrew-medium` | Android सिस्टम वॉइस | `expo-speech` के माध्यम से `he-il-x-heb-local` के साथ बोला जाता है; हिब्रू Piper मॉडल को एक ऐसे फ़ोनेमाइज़र की आवश्यकता है जो Sherpa-ONNX में शामिल नहीं है |
| `ar` | अरबी (`العربية`) | `ar_JO-kareem-low` | Piper (ऑफ़लाइन) | जॉर्डनियन अरबी (`ar_JO`) |
| `es` | स्पेनिश (`Español`) | `es_ES-carl-medium` | Piper (ऑफ़लाइन) | आर्काइव `vits-piper-es_ES-davefx-medium` डाउनलोड करता है |
| `fr` | फ़्रेंच (`Français`) | `fr_FR-siwis-medium` | Piper (ऑफ़लाइन) | `fr_FR-gilles-low` को प्रतिस्थापित किया, जिसकी ध्वनि सही नहीं थी |
| `de` | जर्मन (`Deutsch`) | `de_DE-thorsten-medium` | Piper (ऑफ़लाइन) | उच्च स्पष्टता वाली मानक जर्मन |
| `it` | इतालवी (`Italiano`) | `it_IT-riccardo-medium` | Piper (ऑफ़लाइन) | आर्काइव `vits-piper-it_IT-riccardo-x_low` डाउनलोड करता है |
| `pt` | पुर्तगाली (`Português`) | `pt_BR-faber-medium` | Piper (ऑफ़लाइन) | ब्राज़ीलियाई पुर्तगाली |
| `nl` | डच (`Nederlands`) | `nl_NL-alex-medium` | Piper (ऑफ़लाइन) | आर्काइव `vits-piper-nl_NL-alex-medium` डाउनलोड करता है |
| `ru` | रूसी (`Русский`) | `ru_RU-dmitri-medium` | Piper (ऑफ़लाइन) | मानक रूसी |
| `zh` | चीनी (`中文`) | `zh_CN-huayan-medium` | Piper (ऑफ़लाइन) | मंदारिन चीनी |
| `ja` | जापानी (`日本語`) | `ja_JP-koko-medium` | Android सिस्टम वॉइस | जापानी के लिए कोई Sherpa-ONNX Piper आर्काइव प्रकाशित नहीं है |
| `hi` | हिंदी (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (ऑफ़लाइन) | आर्काइव `vits-piper-hi_IN-rohan-medium` डाउनलोड करता है |

### ⚖️ लाइसेंसिंग सीमा (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** **GPL-3.0** के अंतर्गत लाइसेंस प्राप्त है। जब तक इसे अलग प्रोसेस/IPC सीमा के माध्यम से पृथक न किया जाए, `libpiper` को क्लोज़्ड-सोर्स व्यावसायिक मोबाइल बाइनरी में सीधे लिंक करने पर GPL-3.0 कॉपीलेफ़्ट दायित्व लागू होते हैं।
* **`k2-fsa/sherpa-onnx`** **Apache-2.0** के अंतर्गत लाइसेंस प्राप्त है, जिससे इसका कोर C++/ONNX Runtime Mobile रैपर व्यावसायिक ऐप्स के लिए अनुकूल है। हालाँकि, यदि आपकी आवाज़ **`espeak-ng-data`** (`espeak-ng` **GPL-3.0** है) या GPL/CC-BY-NC वॉइस चेकपॉइंट्स पर निर्भर करती है, तो व्यावसायिक वितरण से पहले Hugging Face (`rhasspy/piper-voices`) पर फ़ोनेमाइज़र और प्रत्येक वॉइस मॉडल दोनों के लाइसेंस की पुष्टि अवश्य करें।

---

## ⚛️ 1. React Native / Expo बाइंडिंग्स ऑडिट (Expo SDK 57 / RN 0.86.3)

DressApp मोबाइल (`apps/mobile`) **Expo SDK `~57.0.20`** और **React Native `0.86.3`** (New Architecture सक्षम) पर चलता है। चूँकि Sherpa-ONNX नेटिव C++ / ONNX Runtime बाइनरी को बंडल करता है, **यह Expo Go के अंदर नहीं चल सकता** — किसी भी React Native एकीकरण के लिए **EAS Dev Client / `npx expo prebuild`** (नेटिव बाइनरी रीबिल्ड) की आवश्यकता होती है।

### रैपर तुलना (`v1.13.x` संरेखण)

| पैकेज | मेंटेनर | आर्किटेक्चर और प्लेटफ़ॉर्म | अपस्ट्रीम `sherpa-onnx` संरेखण | DressApp के लिए स्थिति |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | RN New Architecture **TurboModule** + अंतर्निर्मित **Expo कॉन्फ़िग प्लगइन** (`iOS`, `Android`) | **`v1.12.x`** पर पिन किया गया (जैसे `1.12.35`); **अभी `v1.13.x` पर अपग्रेड नहीं हुआ है** | `v1.13.x` आने के बाद नेटिव मोबाइल के लिए **अनुशंसित प्राथमिक विकल्प** (या Piper VITS मॉडल्स के लिए आज भी `v1.12.x` पर उपयोग करने योग्य) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Expo/RN मॉड्यूल (`iOS`, `Android`, **Web WASM**), `@siteed/audio-studio` के साथ कार्य करता है | npm `v1.3.1` अपस्ट्रीम `v1.13.0` बाइनरी को बंडल करता है | **DressApp द्वारा अपनाया गया** (`1.3.1`); अनुभाग 4 में वर्णित `patch-package` सुधार की आवश्यकता है |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | पुराना बेयर RN ब्रिज (`iOS`, `Android`) | `v1.13.x` से पीछे (अंतिम सक्रियता जनवरी 2026; खुले Expo एसेट बग्स) | DressApp के लिए **अप्रचलित / अनुशंसित नहीं** |

### Expo SDK 57 पैटर्न (`expo-file-system` + Sherpa-ONNX रैपर)

वॉइस मॉडल्स को मांग के अनुसार `FileSystem.documentDirectory` में डाउनलोड और एक्सट्रैक्ट करें (बड़े `.onnx` चेकपॉइंट्स को कभी भी ऐप बाइनरी के अंदर बंडल न करें):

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

## 🤖 2. नेटिव Android (Kotlin) — `sherpa-onnx v1.13.8`

`k2-fsa/sherpa-onnx` Android आर्टिफ़ैक्ट्स **JitPack** या [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) से प्रीबिल्ट `.aar` आर्काइव (वैकल्पिक स्टैटिक `onnxruntime v1.28.2` लिंकिंग के साथ) के माध्यम से वितरित किए जाते हैं।

### Gradle सेटअप (JitPack)

`settings.gradle.kts` में:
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

`app/build.gradle.kts` में:
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### मुख्य Kotlin रैपर (`kotlin-api/Tts.kt`)

`v1.13.x` में, `OfflineTtsVitsModelConfig` को `OfflineTtsModelConfig` के भीतर नेस्ट किया जाता है, जिसे `OfflineTtsConfig` में पास किया जाता है, और `OfflineTts` `(assetManager, config)` लेता है (`context.filesDir` जैसे फ़ाइलसिस्टम पथ से डाउनलोड किए गए मॉडल्स लोड करते समय `assetManager = null`, या APK एसेट्स से लोड करते समय `context.assets` पास करें):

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

## 🍏 3. नेटिव iOS (Swift) — `sherpa-onnx v1.13.8`

### वितरण विकल्प
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` रूट में एक `Package.swift` प्रदान करता है (`v1.13.6+` में SPM iOS टारगेट/उदाहरण सुधार शामिल हैं), जिससे Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`) के माध्यम से सीधा एकीकरण संभव है।
2. **XCFramework (`./build-ios.sh`)**: macOS से स्थानीय रूप से यूनिवर्सल स्लाइस बिल्ड करें और C ब्रिजिंग हेडर के साथ `sherpa-onnx.xcframework` + `onnxruntime.xcframework` एम्बेड करें। *(यदि मैन्युअल रूप से एम्बेड कर रहे हैं, तो App Store Connect आर्काइविंग के लिए सिम्युलेटर `x86_64` / `arm64-simulator` स्लाइस हटा दें।)*

### मुख्य Swift रैपर (`SherpaOnnxOfflineTts`)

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

## 🧩 4. शिप्ड मोबाइल कार्यान्वयन (DressApp)

यह अनुभाग रिकॉर्ड करता है कि `apps/mobile` आज वास्तव में क्या करता है, जिसमें एक भौतिक Android फ़ोन पर परीक्षण के दौरान पाई गई समस्याएँ भी शामिल हैं।

### कोड मैप
| फ़ाइल | भूमिका |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | सिंगलटन सेवा: Piper आर्काइव डाउनलोड और एक्सट्रैक्ट करती है, एक `OfflineTts` को इनिशियलाइज़ करती है, बोलती है, रोकती है, आवाज़ें साफ़ करती है; हिब्रू और जापानी को Android सिस्टम वॉइस पर रूट करती है |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | असिस्टेंट संदेशों पर **Play reply** / **Stop speaking** बटन |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | प्रति भाषा एक चिप के साथ **Offline Piper TTS Test Bench** (**Me → More → Developer & Cache Tools**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | प्रत्येक इंस्टॉल पर लागू होने वाला `patch-package` सुधार (नीचे देखें) |

### वॉइस रूटिंग
1. `he` या `ja` से शुरू होने वाली वॉइस ID को `expo-speech` (`Speech.speak`) के माध्यम से Android सिस्टम इंजन द्वारा बोला जाता है। हिब्रू एक परीक्षण फ़ोन पर सुनकर चुनी गई आवाज़ `he-il-x-heb-local` का उपयोग करता है। यदि वह आवाज़ अनुपस्थित है, तो ऐप पुरुष (male) लेबल वाली आवाज़ पर और फिर कम पिच (`0.8`) पर फ़ॉलबैक करता है।
2. अन्य सभी वॉइस ID को `PIPER_VOICE_ARCHIVES` में खोजा जाता है, `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` से एक बार डाउनलोड (लगभग 25–64 MB) किया जाता है, `documentDirectory/piper-voices/` में एक्सट्रैक्ट किया जाता है, और एक स्थायी `OfflineTts` इंस्टेंस के माध्यम से चलाया जाता है।
3. यदि फ़ोन पर हिब्रू या जापानी वॉइस डेटा इंस्टॉल नहीं है, तो ऐप एक त्रुटि दिखाता है जो **Android Settings → System → Languages → Text-to-speech output** की ओर इंगित करती है।

### सीखे गए सबक (आवाज़ें बदलने से पहले पढ़ें)
* **हिब्रू Piper क्यों नहीं है।** कम्युनिटी हिब्रू मॉडल (`thewh1teagle/piper-he-noa`) अपने `.onnx.json` में `phoneme_type: "hebrew"` घोषित करता है: इसे `espeak-ng` के बजाय एक अलग हिब्रू फ़ोनेमाइज़र के फ़ोनीम पर प्रशिक्षित किया गया था। Sherpa-ONNX केवल `espeak-ng` प्रदान करता है, इसलिए मॉडल को गलत इनपुट मिला और अस्पष्ट वाक् उत्पन्न हुआ। केवल `espeak` फ़ोनीम प्रकार वाले मॉडल ही उपयोग के लिए सुरक्षित हैं।
* **आर्काइव नाम मौजूद होने चाहिए।** इतालवी और डच ने ऐसे आर्काइव की ओर इंगित किया जो कभी प्रकाशित नहीं हुए (`riccardo_fasol-x_low`, `nl_NL-mls-medium`)। वॉइस जोड़ने से पहले हमेशा `tts-models` रिलीज़ की एसेट सूची जांचें।
* **`tokens.txt` को LF लाइन एंडिंग की आवश्यकता है।** जब पहली पंक्ति (स्पेस टोकन) `\r\n` पर समाप्त होती है, तो Sherpa-ONNX उसे गलत पढ़ता है, अंक `3` को दो बार पंजीकृत करता है, और `Duplicated token 3` के साथ ऐप को बंद कर देता है। `tokens.txt` को केवल `\n` के साथ लिखें।
* **`@siteed/sherpa-onnx.rn@1.3.1` Kotlin रैपर पुराना है।** इसकी नेटिव लाइब्रेरी Sherpa-ONNX `v1.13.0` है, जो `OfflineTtsModelConfig` पर `OfflineTtsZipVoiceModelConfig` और `OfflineTtsSupertonicModelConfig` की अपेक्षा करती है; रैपर के `Tts.kt` में ये दोनों नहीं थे, इसलिए पहला संश्लेषण कॉल `ClassNotFoundException` के साथ क्रैश हो गया। पैच दोनों क्लास जोड़ता है और `patch-package` (`apps/mobile/package.json` में `postinstall`) द्वारा स्वचालित रूप से लागू होता है।
* **NDK संस्करण।** Android बिल्ड `apps/mobile/android/build.gradle` में `ndkVersion = "27.0.12077973"` का उपयोग करता है। NDK `27.1.12297006` में `libc.so` अनुपस्थित था, जिससे `react-native-worklets` CMake चरण विफल हो गया।
* **Expo Go नहीं।** ऐप को नेटिव Dev Client बिल्ड की आवश्यकता है।
* **Clear Voices हर डाउनलोड की गई आवाज़ को हटा देता है**, जिसमें परीक्षण के दौरान हाथ से कॉपी की गई कोई भी आवाज़ शामिल है।

### परीक्षण चेकलिस्ट
1. Android फ़ोन पर डीबग बिल्ड इंस्टॉल करें और **Me → More → Developer & Cache Tools** खोलें।
2. प्रत्येक भाषा चिप चुनें और **Test Offline Piper TTS** पर टैप करें। Piper भाषाएँ पहले उपयोग पर डाउनलोड होती हैं, इसलिए Wi-Fi का उपयोग करें।
3. हिब्रू और जापानी के लिए, पुष्टि करें कि Google Speech Services वॉइस डेटा इंस्टॉल है।
4. **Stylist** में, प्रत्येक भाषा के असिस्टेंट संदेश पर **Play reply** पर टैप करें।

---

## ⚠️ प्रोडक्शन के लिए आवश्यक इंजीनियरिंग चेकलिस्ट

* **मेमोरी प्रबंधन और सिंगलटन**: कभी भी प्रत्येक स्पीच कॉल पर `OfflineTts` को इंस्टैंशिएट न करें। `.onnx` ग्राफ़ को बार-बार RAM में लोड करने से Android OOM किल्स या iOS Jetsam टर्मिनेशन ट्रिगर होते हैं। `OfflineTts` को हमेशा एकल स्थायी Singleton इंस्टेंस में रैप करें।
* **स्ट्रीमिंग और लो-लेटेंसी प्लेबैक**: मानक VITS संश्लेषण पूरे वाक्य का PCM ऐरे आउटपुट करता है; जहाँ `libpiper` का उपयोग होता है, वहाँ वाक्य-सीमा चंकिंग को **Piper `v1.8.0` स्प्लिट मॉडल्स** (`encoder.onnx` + `decoder.onnx`) के साथ जोड़ें, जिससे पहला ऑडियो आउटपुट मिलने की लेटेंसी ~0.2 सेकंड तक कम हो जाती है।
* **AV Foundation बाइंडिंग (iOS)**: गैपलेस प्लेबैक के लिए जनरेट किए गए `[Float]` PCM सैंपल्स और `sampleRate` को `AVAudioEngine` / `AVAudioPlayerNode` पर शेड्यूल किए गए `AVAudioPCMBuffer` में मैप करें।
* **बैकग्राउंड एसेट डाउनलोड**: बैकग्राउंड डाउनलोड API (`expo-file-system` बैकग्राउंड टास्क या `react-native-background-downloader`) का उपयोग करके CDN या Hugging Face (`rhasspy/piper-voices`) से मांग के अनुसार वॉइस आर्काइव (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) फ़ेच करें, ताकि OS द्वारा ऐप को सस्पेंड करने पर मल्टी-मेगाबाइट डाउनलोड बाधित न हों।
* **वॉइस फ़ाइलें:** `tokens.txt` को `\n` लाइन एंडिंग का उपयोग करना होगा, और किसी भी आर्काइव URL को ऐप में जोड़ने से पहले उसका `tts-models` रिलीज़ में मौजूद होना आवश्यक है।
* **हार्डवेयर एक्सेलरेशन (`v1.13.8`)**: `sherpa-onnx v1.13.8` विस्तारित NPU/डेलीगेट समर्थन (Android पर Qualcomm QNN और Apple Silicon पर CoreML विकल्पों सहित) के साथ `onnxruntime v1.28.2` को बंडल करता है, हालाँकि VITS फ़ोनेमाइज़्ड ग्राफ़ के लिए `"cpu"` अभी भी सबसे अधिक अनुमानित आधाररेखा (baseline) बना हुआ है।
