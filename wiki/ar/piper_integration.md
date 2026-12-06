# دليل تكامل Piper TTS للهواتف المحمولة (Piper `v1.8.0` و-Sherpa-ONNX `v1.13.8`)

يوثّق هذا الدليل كيفية دمج **Piper TTS (`v1.8.0`)** عبر **`OHF-Voice/piper1-gpl`** و**`Sherpa-ONNX` (`v1.13.8`)** كحلّ لتحويل النص إلى كلام (TTS) يعمل على الجهاز بنسبة 100% دون اتصال بالإنترنت، وذلك عبر React Native (Expo SDK 57) وAndroid الأصلي (Kotlin) وiOS الأصلي (Swift).

> **خط الأساس للإصدارات (ديسمبر 2026)**
> - **محرك Piper TTS:** الإصدار **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)، صدر في 4 سبتمبر 2026؛ حزمة PyPI `piper-tts==1.8.0`).
> - **بيئة تشغيل Sherpa-ONNX للهواتف:** الإصدار **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases))، ويتضمن حزمة **`onnxruntime v1.28.2`**. *(ملاحظة: طُرح الإصدار `sherpa-onnx v2.0.x` أيضاً في أكتوبر–نوفمبر 2026، بينما تستهدف حزم الربط البرمجي لمنصات الهواتف النطاق `v1.12.x`–`v1.13.x`.)*
>
> **DressApp كما تم شحنه (ديسمبر 2026):** يستخدم تطبيق `apps/mobile` الحزمة **`@siteed/sherpa-onnx.rn@1.3.1`**، التي تضمّن بيئة التشغيل الأصلية لـ Sherpa-ONNX بالإصدار **`v1.13.0`**، وتُحمّل أرشيفات أصوات Piper من إصدار `tts-models` على `k2-fsa/sherpa-onnx`، وتنطق **العبرية واليابانية بصوت نظام Android** (`expo-speech`). راجع [4. التنفيذ الفعلي على الهاتف](#-4-التنفيذ-الفعلي-على-الهاتف-dressapp).

---

## 🏛️ ما الجديد في Piper `v1.8.0` والبنية المعمارية

### أبرز ترقيات الإصدار `v1.8.0`
1. **البث منخفض زمن الوصول للنماذج المقسّمة (`libpiper`)**:
   - يمكن تقسيم النماذج إلى وحدة ترميز (Encoder) ووحدة فك ترميز (Decoder) باستخدام الأمر التالي:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     ينتج عن هذا الأمر الملفان `model.encoder.onnx` و`model.decoder.onnx` (بما في ذلك دعم وحدة فك الترميز `fp16` مع تحويل تلقائي للتمثيلات الكامنة `float16`).
   - عند وضعهما معاً، تتعرّف مكتبة `libpiper` (`piper_create`) عليهما تلقائياً وتُشغّل فك ترميز متداخلاً على دفعات يتكيّف مع سرعة المعالجة المقاسة لوحدة فك الترميز، مما يخفض **زمن الوصول إلى أول مقطع صوتي إلى نحو 0.2 ثانية** بدلاً من انتظار تركيب الجملة بأكملها.
2. **ترقيات محوّل الصوتيات (Phonemizer) والتحقق الصارم**:
   - أُضيف المكوّن **`HebrewPhonemizer`** (معالجة التشكيل العبري المعتمدة على Nakdimon) داخل `piper.train.infer_torch`، إلى جانب **محوّل صوتيات أصلي للغة التايلاندية (`TLTK`)**، مع تحديث حزمة `espeak-ng` المدمجة.
   - تُطلق أنواع الصوتيات غير المدعومة الآن استثناء `ValueError` صريحاً بدلاً من الرجوع الصامت إلى مخرجات `espeak-ng` التالفة.
3. **استدلال متعدّد الخيوط أسرع بنحو 3 أضعاف (`libpiper`)**:
   - أُصلحت اختناقات الخيط الواحد في `onnxruntime` داخل `libpiper`. يضبط الاستدلال الآن خيوط التنفيذ الداخلية (intra-op) تلقائياً لتطابق أنوية الأداء على معالجات Apple Silicon، ونصف أنوية العتاد المتاحة على المنصات الأخرى (بحد أقصى 4 خيوط).
4. **إصلاحات C++ والمنصات**:
   - جرى نقل أداة سطر الأوامر (CLI) الخاصة بـ `libpiper` بلغة C++، وإضافة معرّفات متحدث افتراضية للأصوات متعدّدة المتحدثين، وإصلاح أعطال ترويسات WAV عند النصوص الفارغة، وتحسين تحزيم ملفات DLL لأنظمة Windows MSVC/MSYS2.

### الأصول الصوتية المرافقة
يتطلب تركيب الكلام على الجهاز عبر Piper وSherpa-ONNX توفير الأصول التالية لكل صوت (تُستضاف عن بُعد وتُنزَّل عند الطلب):
1. **ملف النموذج (`*.onnx`، أو المقسّم `*.encoder.onnx` + `*.decoder.onnx`)**: أوزان الشبكة العصبية المصرّفة لنموذج VITS.
2. **ملف الإعدادات (`*.onnx.json`)**: البيانات الوصفية للصوت، وقواعد الصوتيات، ومعرّفات المتحدثين.
3. **ملف الرموز (`tokens.txt`)**: يربط الصوتيات والأحرف بمعرّفات رقمية صحيحة تطابق طبقات قاموس المخرجات في النموذج.
4. **ملف المعجم (`lexicon.txt`، اختياري حسب النموذج)**: تجاوزات مفصولة بمسافات لتحويل الكلمات إلى صوتيات.
5. **مجلد بيانات محوّل الصوتيات (`espeak-ng-data`)**: أصول اللغة والصوتيات المصرّفة من `espeak-ng` (أو قواعد Nakdimon للعبرية).

#### أمثلة على الصيغ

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

### مصفوفة الأصوات الافتراضية لـ 13 لغة (DressApp)

يربط تطبيق DressApp لغة واجهة المستخدم تلقائياً بصوتها الافتراضي عند التسجيل وعند تغيير اللغة. تستخدم إحدى عشرة لغة أصوات Piper دون اتصال بالإنترنت، بينما تستخدم العبرية واليابانية صوت نظام Android (راجع [4. التنفيذ الفعلي على الهاتف](#-4-التنفيذ-الفعلي-على-الهاتف-dressapp)):

| رمز اللغة (Locale) | اللغة | معرّف الصوت الافتراضي | المحرّك | ملاحظات |
|---|---|---|---|---|
| `en` | الإنجليزية (`English`) | `en_US-ryan-medium` | Piper (دون اتصال) | يدعم أيضاً `en_US-amy-low` (صوت نسائي) |
| `he` | العبرية (`עברית`) | `he_IL-hebrew-medium` | صوت نظام Android | يُنطق باستخدام `he-il-x-heb-local` عبر `expo-speech`؛ يحتاج نموذج Piper العبري إلى محوّل صوتيات لا يتضمّنه Sherpa-ONNX |
| `ar` | العربية | `ar_JO-kareem-low` | Piper (دون اتصال) | العربية الأردنية (`ar_JO`) |
| `es` | الإسبانية (`Español`) | `es_ES-carl-medium` | Piper (دون اتصال) | يُنزّل الأرشيف `vits-piper-es_ES-davefx-medium` |
| `fr` | الفرنسية (`Français`) | `fr_FR-siwis-medium` | Piper (دون اتصال) | حلّ محل `fr_FR-gilles-low` الذي لم يكن صوته طبيعياً |
| `de` | الألمانية (`Deutsch`) | `de_DE-thorsten-medium` | Piper (دون اتصال) | ألمانية قياسية عالية الوضوح |
| `it` | الإيطالية (`Italiano`) | `it_IT-riccardo-medium` | Piper (دون اتصال) | يُنزّل الأرشيف `vits-piper-it_IT-riccardo-x_low` |
| `pt` | البرتغالية (`Português`) | `pt_BR-faber-medium` | Piper (دون اتصال) | البرتغالية البرازيلية |
| `nl` | الهولندية (`Nederlands`) | `nl_NL-alex-medium` | Piper (دون اتصال) | يُنزّل الأرشيف `vits-piper-nl_NL-alex-medium` |
| `ru` | الروسية (`Русский`) | `ru_RU-dmitri-medium` | Piper (دون اتصال) | الروسية القياسية |
| `zh` | الصينية (`中文`) | `zh_CN-huayan-medium` | Piper (دون اتصال) | الصينية الماندرينية |
| `ja` | اليابانية (`日本語`) | `ja_JP-koko-medium` | صوت نظام Android | لم يُنشر أرشيف Piper من Sherpa-ONNX للغة اليابانية |
| `hi` | الهندية (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (دون اتصال) | يُنزّل الأرشيف `vits-piper-hi_IN-rohan-medium` |

### ⚖️ حدود الترخيص (App Store / Play Store)
* تخضع مكتبة **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** لترخيص **GPL-3.0**. يؤدي ربط `libpiper` مباشرة داخل تطبيق هاتف تجاري مغلق المصدر إلى فرض التزامات الحقوق المتروكة (Copyleft) لترخيص GPL-3.0 ما لم يُعزل عبر عملية مستقلة أو حدود اتصال بين العمليات (IPC).
* تخضع مكتبة **`k2-fsa/sherpa-onnx`** لترخيص **Apache-2.0**، مما يجعل غلافها الأساسي المكتوب بلغة C++ وONNX Runtime Mobile ملائماً للتطبيقات التجارية. ومع ذلك، إذا كان الصوت يعتمد على **`espeak-ng-data`** (حيث يخضع `espeak-ng` لترخيص **GPL-3.0**) أو على نقاط حفظ (Checkpoints) صوتية خاضعة لترخيص GPL أو CC-BY-NC، فيجب التحقق من تراخيص كل من محوّل الصوتيات ونموذج الصوت الفردي على Hugging Face (`rhasspy/piper-voices`) قبل التوزيع التجاري.

---

## ⚛️ 1. تدقيق حزم الربط لـ React Native / Expo (Expo SDK 57 / RN 0.86.3)

يعمل تطبيق DressApp للهواتف (`apps/mobile`) على **Expo SDK `~57.0.20`** مع **React Native `0.86.3`** (مع تفعيل New Architecture). ولأن Sherpa-ONNX يضمّن ملفات ثنائية أصلية بلغة C++ وONNX Runtime، **لا يمكن تشغيله داخل Expo Go** — إذ يتطلب أي تكامل مع React Native استخدام **EAS Dev Client / `npx expo prebuild`** (إعادة بناء الملف الثنائي الأصلي).

### مقارنة حزم التغليف (التوافق مع `v1.13.x`)

| الحزمة | المطوّر | البنية والمنصات | التوافق مع `sherpa-onnx` الأصلي | الحالة بالنسبة إلى DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | وحدة **TurboModule** لـ RN New Architecture + **ملحق إعداد Expo** مدمج (`iOS`، `Android`) | مثبّتة على **`v1.12.x`** (مثل `1.12.35`)؛ **لم تُرقَّ بعد إلى `v1.13.x`** | **المرشّح الرئيسي الموصى به** للهواتف الأصلية فور صدور دعم `v1.13.x` (أو للاستخدام حالياً على `v1.12.x` مع نماذج Piper VITS) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | وحدة Expo/RN (`iOS`، `Android`، **Web WASM**)، وتعمل مع `@siteed/audio-studio` | تضمّن حزمة npm `v1.3.1` الملفات الثنائية للإصدار الأصلي `v1.13.0` | **معتمدة في DressApp** (`1.3.1`)؛ تتطلب إصلاح `patch-package` الموضّح في القسم 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | جسر RN قديم بدون Expo (`iOS`، `Android`) | متأخرة عن `v1.13.x` (آخر نشاط في يناير 2026؛ أعطال مفتوحة في أصول Expo) | **متوقفة / غير موصى بها** لتطبيق DressApp |

### نمط Expo SDK 57 (`expo-file-system` + غلاف Sherpa-ONNX)

يجب تنزيل نماذج الصوت وفك ضغطها عند الطلب داخل `FileSystem.documentDirectory` (يُمنع تضمين ملفات `.onnx` الكبيرة داخل الحزمة الثنائية للتطبيق):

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

## 🤖 2. Android الأصلي (Kotlin) — `sherpa-onnx v1.13.8`

تُوزّع حزم Android لمكتبة `k2-fsa/sherpa-onnx` عبر **JitPack** أو كأرشيفات `.aar` مبنية مسبقاً من [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (مع ربط اختياري ثابت لمكتبة `onnxruntime v1.28.2`).

### إعداد Gradle (JitPack)

في ملف `settings.gradle.kts`:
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

في ملف `app/build.gradle.kts`:
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### غلاف Kotlin الأساسي (`kotlin-api/Tts.kt`)

في الإصدار `v1.13.x`، تتداخل البنية `OfflineTtsVitsModelConfig` داخل `OfflineTtsModelConfig`، التي تُمرّر بدورها إلى `OfflineTtsConfig`، وتستقبل الفئة `OfflineTts` المعاملين `(assetManager, config)` (حيث يُمرّر `assetManager = null` عند تحميل النماذج المنزّلة من مسارات نظام الملفات مثل `context.filesDir`، أو `context.assets` عند التحميل من أصول حزمة APK):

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

## 🍏 3. iOS الأصلي (Swift) — `sherpa-onnx v1.13.8`

### خيارات التوزيع
1. **مدير حزم Swift (`Package.swift`)**: يوفّر مستودع `k2-fsa/sherpa-onnx` ملف `Package.swift` في الجذر (مع إصلاحات أهداف iOS وأمثلة SPM المدرجة في `v1.13.6+`)، مما يتيح التكامل المباشر عبر Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: بناء شرائح شاملة محلياً من نظام macOS وتضمين `sherpa-onnx.xcframework` و`onnxruntime.xcframework` مع ترويسة ربط بلغة C (Bridging Header). *(عند الأرشفة لمتجر App Store Connect، يجب تجريد شرائح المحاكي `x86_64` / `arm64-simulator` في حال التضمين اليدوي.)*

### غلاف Swift الأساسي (`SherpaOnnxOfflineTts`)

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

## 🧩 4. التنفيذ الفعلي على الهاتف (DressApp)

يوثّق هذا القسم ما يفعله تطبيق `apps/mobile` فعلياً اليوم، بما في ذلك المشكلات التي اكتُشفت أثناء الاختبار على هاتف Android حقيقي.

### خريطة الشيفرة
| الملف | الدور |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | خدمة Singleton: تُنزّل وتستخرج أرشيفات Piper، وتُهيّئ مثيلاً واحداً من `OfflineTts`، وتنطق وتوقف وتمسح الأصوات؛ وتوجّه العبرية واليابانية إلى صوت نظام Android |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | زر **تشغيل الرد** / **إيقاف النطق** على رسائل المساعد |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **منصة اختبار Piper TTS دون اتصال** مع شريحة واحدة لكل لغة (**أنا ← المزيد ← أدوات المطوّر والذاكرة المؤقتة**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | إصلاح `patch-package` يُطبّق تلقائياً عند كل تثبيت (انظر أدناه) |

### توجيه الأصوات
1. تُنطق معرّفات الأصوات التي تبدأ بـ `he` أو `ja` بواسطة محرّك نظام Android عبر `expo-speech` (`Speech.speak`). تستخدم العبرية الصوت `he-il-x-heb-local` الذي اختير سماعياً على هاتف اختبار. وإذا كان هذا الصوت مفقوداً، يتراجع التطبيق إلى صوت موسوم بأنه ذكوري، ثم إلى درجة صوت منخفضة (`0.8`).
2. يُبحث عن كل معرّف صوت آخر في `PIPER_VOICE_ARCHIVES`، ويُنزّل مرة واحدة من `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (نحو 25–64 MB)، ويُستخرج إلى `documentDirectory/piper-voices/`، ويُشغّل عبر مثيل `OfflineTts` واحد دائم.
3. إذا لم تكن بيانات الصوت العبرية أو اليابانية مثبّتة على الهاتف، يعرض التطبيق رسالة خطأ تشير إلى **إعدادات Android ← النظام ← اللغات ← مخرجات تحويل النص إلى كلام**.

### الدروس المستفادة (اقرأ قبل تغيير الأصوات)
* **لماذا لا تستخدم العبرية محرّك Piper.** يصرّح النموذج المجتمعي العبري (`thewh1teagle/piper-he-noa`) بـ `phoneme_type: "hebrew"` في ملف `.onnx.json` الخاص به: فقد دُرّب على صوتيات من محوّل صوتيات عبري منفصل وليس من `espeak-ng`. لا يوفّر Sherpa-ONNX سوى `espeak-ng`، لذا تلقّى النموذج مدخلات خاطئة وأنتج كلاماً غير واضح. فقط النماذج ذات نوع الصوتيات `espeak` آمنة للاستخدام.
* **يجب أن تكون أسماء الأرشيفات موجودة.** كانت الإيطالية والهولندية تشيران إلى أرشيفات لم تُنشر قط (`riccardo_fasol-x_low`، `nl_NL-mls-medium`). تحقّق دائماً من قائمة الأصول في إصدار `tts-models` قبل إضافة أي صوت.
* **يحتاج `tokens.txt` إلى نهايات أسطر LF.** يقرأ Sherpa-ONNX السطر الأول (رمز المسافة) بشكل خاطئ عندما ينتهي بـ `\r\n`، ويسجّل الرقم `3` مرتين، ويُنهي التطبيق بالخطأ `Duplicated token 3`. اكتب `tokens.txt` باستخدام `\n` فقط.
* **غلاف Kotlin في `@siteed/sherpa-onnx.rn@1.3.1` قديم.** مكتبته الأصلية هي Sherpa-ONNX `v1.13.0` التي تتوقع `OfflineTtsZipVoiceModelConfig` و`OfflineTtsSupertonicModelConfig` على `OfflineTtsModelConfig`؛ وكان ملف `Tts.kt` في الغلاف يفتقر إليهما، لذا تعطل أول استدعاء للتركيب بالخطأ `ClassNotFoundException`. يضيف التصحيح كلا الصنفين ويُطبّق تلقائياً عبر `patch-package` (`postinstall` في `apps/mobile/package.json`).
* **إصدار NDK.** يستخدم بناء Android القيمة `ndkVersion = "27.0.12077973"` في `apps/mobile/android/build.gradle`. كان الإصدار `27.1.12297006` يفتقر إلى `libc.so`، مما تسبب في فشل خطوة CMake لحزمة `react-native-worklets`.
* **لا يدعم Expo Go.** يتطلب التطبيق بناء Dev Client أصلياً.
* **يمسح إجراء Clear Voices جميع الأصوات المنزّلة**، بما في ذلك أي صوت نُسخ يدوياً أثناء الاختبار.

### قائمة التحقق للاختبار
1. ثبّت بناء التصحيح (debug build) على هاتف Android وافتح **أنا ← المزيد ← أدوات المطوّر والذاكرة المؤقتة**.
2. اختر شريحة كل لغة واضغط على **Test Offline Piper TTS**. تُنزّل لغات Piper عند أول استخدام، لذا استخدم Wi-Fi.
3. بالنسبة إلى العبرية واليابانية، تأكّد من تثبيت بيانات الصوت الخاصة بخدمات Google Speech Services.
4. في **المنسّق**، اضغط على **تشغيل الرد** في رسالة للمساعد بكل لغة.

---

## ⚠️ قائمة التحقق الهندسية الأساسية لبيئة الإنتاج

* **إدارة الذاكرة والنسخة الوحيدة (Singleton)**: يُمنع إنشاء مثيل جديد من `OfflineTts` عند كل طلب نطق. يؤدي تكرار تحميل رسوم `.onnx` البيانية إلى ذاكرة الوصول العشوائي (RAM) إلى إنهاء التطبيق بسبب نفاد الذاكرة (OOM) في Android أو إنهاء العملية عبر Jetsam في iOS. يجب دائماً تغليف `OfflineTts` داخل مثيل Singleton واحد دائم.
* **البث والتشغيل بزمن وصول منخفض**: يُخرج تركيب VITS القياسي مصفوفات PCM لجملة كاملة؛ يُنصح بمزاوجة تقسيم النص عند حدود الجمل مع **نماذج Piper `v1.8.0` المقسّمة** (`encoder.onnx` + `decoder.onnx`) حيثما تُستخدم مكتبة `libpiper`، مما يقلّص زمن الوصول إلى أول مقطع صوتي إلى نحو 0.2 ثانية.
* **الربط مع AV Foundation (iOS)**: يجب ربط عينات PCM الناتجة من النوع `[Float]` ومعدّل العيّنات (`sampleRate`) داخل مخزن `AVAudioPCMBuffer` مجدول على `AVAudioEngine` / `AVAudioPlayerNode` لضمان تشغيل متواصل دون فجوات.
* **تنزيل الأصول في الخلفية**: يجب جلب أرشيفات الصوت (`.onnx`، `.onnx.json`، `tokens.txt`، `espeak-ng-data`) عند الطلب من شبكة CDN أو Hugging Face (`rhasspy/piper-voices`) باستخدام واجهات التنزيل في الخلفية (مهام الخلفية في `expo-file-system` أو `react-native-background-downloader`) حتى لا يؤدي تعليق التطبيق من قِبل نظام التشغيل إلى انقطاع التنزيلات متعدّدة الميغابايت.
* **ملفات الصوت:** يجب أن يستخدم `tokens.txt` نهايات الأسطر `\n`، ويجب أن يكون أي رابط أرشيف موجوداً في إصدار `tts-models` قبل إضافته إلى التطبيق.
* **تسريع العتاد (`v1.13.8`)**: يتضمن الإصدار `sherpa-onnx v1.13.8` مكتبة `onnxruntime v1.28.2` مع دعم موسّع لوحدات المعالجة العصبية ومفوّضات العتاد (بما في ذلك Qualcomm QNN على Android وخيارات CoreML على معالجات Apple Silicon)، غير أن المزوّد `"cpu"` يظل خط الأساس الأكثر استقراراً وقابلية للتنبؤ عبر الرسوم الصوتية لنماذج VITS.
