# מדריך אינטגרציה למובייל עבור Piper TTS (Piper `v1.8.0` ו-Sherpa-ONNX `v1.13.8`)

מדריך זה מתעד כיצד לשלב את **Piper TTS (`v1.8.0`)** באמצעות **`OHF-Voice/piper1-gpl`** ואת **`Sherpa-ONNX` (`v1.13.8`)** כפתרון המרת טקסט לדיבור (TTS) הפועל ב-100% במצב לא מקוון על גבי המכשיר, עבור React Native (Expo SDK 57), Android נייטיב (Kotlin) ו-iOS נייטיב (Swift).

> **בסיס גרסאות (דצמבר 2026)**
> - **מנוע Piper TTS:** גרסה **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), שוחררה ב-4 בספטמבר 2026; חבילת PyPI `piper-tts==1.8.0`).
> - **סביבת ריצה למובייל Sherpa-ONNX:** גרסה **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), הכוללת את **`onnxruntime v1.28.2`**. *(הערה: גרסת `sherpa-onnx v2.0.x` הוצגה אף היא באוקטובר–נובמבר 2026, בעוד שקישורי המערכת הסביבתית למובייל מכוונים לטווח הגרסאות `v1.12.x`–`v1.13.x`.)*
>
> **DressApp בגרסה שנמסרה (דצמבר 2026):** האפליקציה `apps/mobile` משתמשת בחבילת **`@siteed/sherpa-onnx.rn@1.3.1`**, האורזת את סביבת הריצה הנייטיב של Sherpa-ONNX בגרסה **`v1.13.0`**, טוענת ארכיוני קול של Piper מתוך מהדורת `tts-models` של `k2-fsa/sherpa-onnx`, ומדברת **עברית ויפנית באמצעות קול המערכת של Android** (`expo-speech`). ראו [4. מימוש מובייל בפועל](#-4-מימוש-מובייל-בפועל-dressapp).

---

## 🏛️ מה חדש ב-Piper `v1.8.0` והארכיטקטורה

### שדרוגים מרכזיים בגרסה `v1.8.0`
1. **הזרמה (Streaming) בהשהיה נמוכה למודלים מפוצלים (`libpiper`)**:
   - ניתן לפצל מודלים למקודד (Encoder) ולמפענח (Decoder) באמצעות הפקודה:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     פקודה זו מייצרת את הקבצים `model.encoder.onnx` ו-`model.decoder.onnx` (כולל תמיכה במפענח `fp16` עם המרה אוטומטית של ערכים לטנטיים מסוג `float16`).
   - כאשר הקבצים ממוקמים יחד, ספריית `libpiper` (`piper_create`) מזהה אותם אוטומטית ומריצה פענוח מקטעים חופף המותאם לקצב העיבוד הנמדד של המפענח, מה שמקצר את **זמן ההמתנה לאודיו ראשון לכ-~0.2 שניות** במקום להמתין לסינתזה של המשפט כולו.
2. **שדרוגים בממיר הפונמות (Phonemizer) ואימות קפדני**:
   - נוסף רכיב **`HebrewPhonemizer`** (טיפול בניקוד המבוסס על Nakdimon) בתוך `piper.train.infer_torch`, וכן **ממיר פונמות נייטיב לתאית (`TLTK`)**, לצד גרסה מעודכנת המובנית של `espeak-ng`.
   - סוגי פונמות שאינם נתמכים מעלים כעת שגיאת `ValueError` מפורשת במקום חזרה שקטה לפלט משובש של `espeak-ng`.
3. **הסקה (Inference) מרובת-תהליכונים מהירה יותר פי ~3 (`libpiper`)**:
   - תוקנו צווארי בקבוק של תהליכון יחיד ב-`onnxruntime` בתוך `libpiper`. ההסקה מתאימה כעת אוטומטית את מספר התהליכונים הפנימיים (intra-op) לליבות הביצועים במעבדי Apple Silicon, ולמחצית מליבות החומרה הזמינות במכשירים אחרים (במגבלה של עד 4 תהליכונים).
4. **תיקוני C++ ופלטפורמות**:
   - הוסב ממשק שורת הפקודה (CLI) של `libpiper` בשפת C++, נוספו מזהי דובר ברירת מחדל לקולות מרובי-דוברים, תוקנו קריסות כותרות WAV עבור טקסט ריק, ושופרה אריזת קובצי DLL עבור Windows MSVC/MSYS2.

### נכסי קול נלווים
סינתזת דיבור על גבי המכשיר באמצעות Piper ו-Sherpa-ONNX דורשת את הנכסים הבאים לכל קול (מאוחסנים מרחוק ומורדים לפי דרישה):
1. **קובץ מודל (`*.onnx`, או מפוצל: `*.encoder.onnx` + `*.decoder.onnx`)**: משקולות רשת העצבים המהודרות של VITS.
2. **קובץ תצורה (`*.onnx.json`)**: מטא-דאטה של הקול, כללי פונמות ומזהי דוברים.
3. **קובץ אסימונים (`tokens.txt`)**: ממפה פונמות ותווים למזהים מספריים שלמים התואמים לשכבות מילון הפלט של המודל.
4. **קובץ לקסיקון (`lexicon.txt`, אופציונלי בהתאם למודל)**: דריסות ידניות מופרדות ברווחים של מיפוי מילים לפונמות.
5. **תיקיית נתוני ממיר הפונמות (`espeak-ng-data`)**: נכסי שפה ופונמות מהודרים מתוך `espeak-ng` (או כללי Nakdimon עבור עברית).

#### פורמטים לדוגמה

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

### מטריצת קולות ברירת המחדל ל-13 שפות (DressApp)

אפליקציית DressApp ממפה אוטומטית את שפת הממשק של המשתמש לקול ברירת המחדל שלה בעת ההרשמה ובעת החלפת שפה. אחת עשרה שפות משתמשות בקולות Piper לא מקוונים; עברית ויפנית משתמשות בקול המערכת של Android (ראו [4. מימוש מובייל בפועל](#-4-מימוש-מובייל-בפועל-dressapp)):

| קוד אזור (Locale) | שפה | מזהה קול ברירת מחדל | מנוע | הערות |
|---|---|---|---|---|
| `en` | אנגלית (`English`) | `en_US-ryan-medium` | Piper (לא מקוון) | תומך גם ב-`en_US-amy-low` (קול נשי) |
| `he` | עברית | `he_IL-hebrew-medium` | קול מערכת של Android | מדובר באמצעות `he-il-x-heb-local` דרך `expo-speech`; מודל ה-Piper העברי דורש ממיר פונמות ש-Sherpa-ONNX אינו כולל |
| `ar` | ערבית (`العربية`) | `ar_JO-kareem-low` | Piper (לא מקוון) | ערבית ירדנית (`ar_JO`) |
| `es` | ספרדית (`Español`) | `es_ES-carl-medium` | Piper (לא מקוון) | מוריד את הארכיון `vits-piper-es_ES-davefx-medium` |
| `fr` | צרפתית (`Français`) | `fr_FR-siwis-medium` | Piper (לא מקוון) | החליף את `fr_FR-gilles-low`, שנשמע לא טבעי |
| `de` | גרמנית (`Deutsch`) | `de_DE-thorsten-medium` | Piper (לא מקוון) | גרמנית תקנית בצלילות גבוהה |
| `it` | איטלקית (`Italiano`) | `it_IT-riccardo-medium` | Piper (לא מקוון) | מוריד את הארכיון `vits-piper-it_IT-riccardo-x_low` |
| `pt` | פורטוגזית (`Português`) | `pt_BR-faber-medium` | Piper (לא מקוון) | פורטוגזית ברזילאית |
| `nl` | הולנדית (`Nederlands`) | `nl_NL-alex-medium` | Piper (לא מקוון) | מוריד את הארכיון `vits-piper-nl_NL-alex-medium` |
| `ru` | רוסית (`Русский`) | `ru_RU-dmitri-medium` | Piper (לא מקוון) | רוסית תקנית |
| `zh` | סינית (`中文`) | `zh_CN-huayan-medium` | Piper (לא מקוון) | סינית מנדרינית |
| `ja` | יפנית (`日本語`) | `ja_JP-koko-medium` | קול מערכת של Android | לא פורסם ארכיון Piper של Sherpa-ONNX עבור יפנית |
| `hi` | הינדי (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (לא מקוון) | מוריד את הארכיון `vits-piper-hi_IN-rohan-medium` |

### ⚖️ גבולות רישוי (App Store / Play Store)
* ספריית **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** מופצת תחת רישיון **GPL-3.0**. קישור ישיר של `libpiper` לתוך קובץ בינארי מסחרי סגור למובייל מחיל חובות Copyleft של GPL-3.0, אלא אם כן הרכיב מבודד באמצעות תהליך נפרד או גבול תקשורת בין-תהליכים (IPC).
* ספריית **`k2-fsa/sherpa-onnx`** מופצת תחת רישיון **Apache-2.0**, מה שהופך את מעטפת הליבה שלה (C++/ONNX Runtime Mobile) לידידותית לאפליקציות מסחריות. עם זאת, אם הקול הנבחר מסתמך על **`espeak-ng-data`** (`espeak-ng` מופץ תחת **GPL-3.0**) או על נקודות ביקורת (Checkpoints) קוליות תחת רישיון GPL או CC-BY-NC, יש לוודא את רישיונות ממיר הפונמות ומודל הקול הפרטני ב-Hugging Face (`rhasspy/piper-voices`) לפני הפצה מסחרית.

---

## ⚛️ 1. סקירת קישורים עבור React Native / Expo (Expo SDK 57 / RN 0.86.3)

אפליקציית DressApp למובייל (`apps/mobile`) מריצה את **Expo SDK `~57.0.20`** עם **React Native `0.86.3`** (כאשר ה-New Architecture מופעלת). מכיוון ש-Sherpa-ONNX אורזת קבצים בינאריים נייטיביים של C++ ו-ONNX Runtime, **לא ניתן להריץ אותה בתוך Expo Go** — כל אינטגרציה עם React Native דורשת **EAS Dev Client / `npx expo prebuild`** (בנייה מחדש של הבינארי הנייטיבי).

### השוואת מעטפות (תאימות לגרסת `v1.13.x`)

| חבילה | מתחזק | ארכיטקטורה ופלטפורמות | תאימות ל-`sherpa-onnx` המקורי | סטטוס עבור DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | מודול **TurboModule** של RN New Architecture + **תוסף תצורה של Expo** מובנה (`iOS`, `Android`) | מקובעת לגרסה **`v1.12.x`** (לדוגמה, `1.12.35`); **טרם שודרגה לגרסת `v1.13.x`** | **מועמדת ראשית מומלצת** למובייל נייטיב ברגע שתנחת גרסת `v1.13.x` (או לשימוש כבר היום עם `v1.12.x` עבור מודלי Piper VITS) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | מודול Expo/RN (`iOS`, `Android`, **Web WASM**), משתלב עם `@siteed/audio-studio` | חבילת npm `v1.3.1` אורזת קבצים בינאריים של `v1.13.0` המקורית | **אומצה על ידי DressApp** (`1.3.1`); דורשת את תיקון ה-`patch-package` המתואר בסעיף 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | גשר RN ישן ללא מעטפת Expo (`iOS`, `Android`) | מפגרת מאחורי `v1.13.x` (פעילות אחרונה בינואר 2026; באגים פתוחים בנכסי Expo) | **מיושנת / לא מומלצת** עבור DressApp |

### תבנית Expo SDK 57 (`expo-file-system` + מעטפת Sherpa-ONNX)

יש להוריד ולחלץ מודלים של קול לפי דרישה אל תוך `FileSystem.documentDirectory` (אין לארוז קובצי `.onnx` גדולים בתוך הבינארי של האפליקציה):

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

## 🤖 2. Android נייטיב (Kotlin) — `sherpa-onnx v1.13.8`

רכיבי ה-Android של `k2-fsa/sherpa-onnx` מופצים דרך **JitPack** או כארכיוני `.aar` בנויים מראש מתוך [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (עם אפשרות לקישור סטטי של `onnxruntime v1.28.2`).

### הגדרת Gradle (JitPack)

בקובץ `settings.gradle.kts`:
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

בקובץ `app/build.gradle.kts`:
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### מעטפת ליבה ב-Kotlin (`kotlin-api/Tts.kt`)

בגרסת `v1.13.x`, המחלקה `OfflineTtsVitsModelConfig` מקוננת בתוך `OfflineTtsModelConfig`, שמועברת אל `OfflineTtsConfig`, והמחלקה `OfflineTts` מקבלת `(assetManager, config)` (יש להעביר `assetManager = null` בעת טעינת מודלים שהורדו לנתיבי מערכת קבצים כגון `context.filesDir`, או `context.assets` בעת טעינה מנכסי ה-APK):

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

## 🍏 3. iOS נייטיב (Swift) — `sherpa-onnx v1.13.8`

### אפשרויות הפצה
1. **מנהל החבילות של Swift (`Package.swift`)**: מאגר `k2-fsa/sherpa-onnx` מספק קובץ `Package.swift` בתיקיית השורש (כולל תיקוני יעד ודוגמאות iOS עבור SPM שנכללו החל מגרסת `v1.13.6+`), מה שמאפשר שילוב ישיר דרך Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: ניתן לבנות פרוסות אוניברסליות מקומית ממחשב macOS ולהטמיע את `sherpa-onnx.xcframework` + `onnxruntime.xcframework` עם קובץ Bridging Header של C. *(לצורך העלאה ל-App Store Connect, יש להסיר את פרוסות הסימולטור `x86_64` / `arm64-simulator` אם מתבצעת הטמעה ידנית.)*

### מעטפת ליבה ב-Swift (`SherpaOnnxOfflineTts`)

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

## 🧩 4. מימוש מובייל בפועל (DressApp)

סעיף זה מתעד את מה ש-`apps/mobile` מבצעת בפועל כיום, כולל הבעיות שנמצאו במהלך בדיקות על טלפון Android פיזי.

### מפת קוד
| קובץ | תפקיד |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | שירות Singleton: מוריד ומחלץ ארכיוני Piper, מאתחל מופע יחיד של `OfflineTts`, מדבר, עוצר ומנקה קולות; מנתב עברית ויפנית לקול המערכת של Android |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | כפתור **השמע תשובה** / **עצור דיבור** בהודעות העוזר |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **סביבת בדיקה ל-Piper TTS לא מקוון** עם שבב אחד לכל שפה (**אני ← עוד ← כלי פיתוח ומטמון**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | תיקון `patch-package` המוחל בכל התקנה (ראו להלן) |

### ניתוב קולות
1. מזהי קול המתחילים ב-`he` או ב-`ja` מדוברים על ידי מנוע המערכת של Android באמצעות `expo-speech` (`Speech.speak`). בעברית נעשה שימוש בקול `he-il-x-heb-local`, שנבחר לפי שמיעה על גבי טלפון בדיקה. אם קול זה חסר, האפליקציה נסוגה לקול המסומן כגברי, ולאחר מכן לגובה צליל מונמך (`0.8`).
2. כל מזהה קול אחר מאותר בתוך `PIPER_VOICE_ARCHIVES`, מורד פעם אחת מהכתובת `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (בנפח של כ-25–64 MB), מחולץ אל `documentDirectory/piper-voices/`, ומנוגן דרך מופע `OfflineTts` קבוע יחיד.
3. אם נתוני הקול עבור עברית או יפנית אינם מותקנים בטלפון, האפליקציה מציגה שגיאה המפנה אל **הגדרות Android ← מערכת ← שפות ← פלט טקסט לדיבור**.

### לקחים שנלמדו (קראו לפני שינוי קולות)
* **מדוע עברית אינה ב-Piper.** המודל הקהילתי לעברית (`thewh1teagle/piper-he-noa`) מצהיר על `phoneme_type: "hebrew"` בקובץ `.onnx.json` שלו: הוא אומן על פונמות מממיר פונמות עברי נפרד, ולא מ-`espeak-ng`. ספריית Sherpa-ONNX מציעה רק את `espeak-ng`, ולכן המודל קיבל קלט שגוי והפיק דיבור לא ברור. רק מודלים עם סוג פונמות `espeak` בטוחים לשימוש.
* **שמות הארכיונים חייבים להיות קיימים.** איטלקית והולנדית הצביעו בעבר על ארכיונים שמעולם לא פורסמו (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). יש לבדוק תמיד את רשימת הנכסים של מהדורת `tts-models` לפני הוספת קול.
* **הקובץ `tokens.txt` חייב להשתמש בסיומות שורה LF.** ספריית Sherpa-ONNX קוראת את השורה הראשונה (אסימון הרווח) באופן שגוי כאשר היא מסתיימת ב-`\r\n`, רושמת את הספרה `3` פעמיים, ומפילה את האפליקציה עם השגיאה `Duplicated token 3`. יש לכתוב את `tokens.txt` עם `\n` בלבד.
* **מעטפת ה-Kotlin של `@siteed/sherpa-onnx.rn@1.3.1` אינה מעודכנת.** הספרייה הנייטיב שלה היא Sherpa-ONNX `v1.13.0`, המצפה ל-`OfflineTtsZipVoiceModelConfig` ול-`OfflineTtsSupertonicModelConfig` על גבי `OfflineTtsModelConfig`; בקובץ `Tts.kt` של המעטפת היו חסרות מחלקות אלה, ולכן קריאת הסינתזה הראשונה קרסה עם `ClassNotFoundException`. הטלאי מוסיף את שתי המחלקות ומוחל אוטומטית על ידי `patch-package` (`postinstall` בקובץ `apps/mobile/package.json`).
* **גרסת NDK.** בניית ה-Android משתמשת ב-`ndkVersion = "27.0.12077973"` בקובץ `apps/mobile/android/build.gradle`. בגרסת NDK `27.1.12297006` היה חסר הקובץ `libc.so`, מה ששבר את שלב ה-CMake של `react-native-worklets`.
* **ללא Expo Go.** האפליקציה דורשת בניית Dev Client נייטיב.
* **פעולת Clear Voices מוחקת כל קול שהורד**, כולל כל קול שהועתק ידנית במהלך בדיקות.

### רשימת בדיקות
1. התקינו את בניית הדיבאג על טלפון Android ופתחו את **אני ← עוד ← כלי פיתוח ומטמון**.
2. בחרו כל שבב שפה והקישו על **Test Offline Piper TTS**. שפות Piper מורדות בשימוש ראשון, לכן השתמשו ב-Wi-Fi.
3. עבור עברית ויפנית, ודאו שנתוני הקול של Google Speech Services מותקנים.
4. במסך **סטייליסט**, הקישו על **השמע תשובה** בהודעת עוזר בכל אחת מהשפות.

---

## ⚠️ רשימת בדיקה הנדסית חיונית לסביבת הייצור

* **ניהול זיכרון ומופע יחיד (Singleton)**: אין ליצור מופע של `OfflineTts` עבור כל קריאת דיבור. טעינה חוזרת של גרפי `.onnx` לזיכרון RAM גורמת לקריסות OOM ב-Android או לסגירת התהליך על ידי Jetsam ב-iOS. יש לעטוף תמיד את `OfflineTts` במופע Singleton יחיד וקבוע.
* **הזרמה וניגון בהשהיה נמוכה**: סינתזת VITS תקנית מחזירה מערכי PCM של משפט שלם; מומלץ לשלב פיצול בגבולות משפטים יחד עם **מודלים מפוצלים של Piper `v1.8.0`** (`encoder.onnx` + `decoder.onnx`) במקומות שבהם נעשה שימוש ב-`libpiper`, ובכך להפחית את ההשהיה עד לאודיו ראשון לכ-~0.2 שניות.
* **קישור ל-AV Foundation (iOS)**: יש למפות את דגימות ה-PCM מסוג `[Float]` ואת קצב הדגימה (`sampleRate`) אל תוך `AVAudioPCMBuffer` המתוזמן על גבי `AVAudioEngine` / `AVAudioPlayerNode` לקבלת השמעה רציפה ללא הפסקות.
* **הורדת נכסים ברקע**: יש להוריד ארכיוני קול (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) לפי דרישה מ-CDN או מ-Hugging Face (`rhasspy/piper-voices`) באמצעות ממשקי הורדה ברקע (משימות רקע של `expo-file-system` או `react-native-background-downloader`), כך שהשהיית האפליקציה על ידי מערכת ההפעלה לא תקטע הורדות של מספר מגה-בייט.
* **קבצי קול:** הקובץ `tokens.txt` חייב להשתמש בסיומות שורה מסוג `\n`, וכל כתובת URL של ארכיון חייבת להיות קיימת במהדורת `tts-models` לפני הוספתה לאפליקציה.
* **האצת חומרה (`v1.13.8`)**: גרסת `sherpa-onnx v1.13.8` כוללת את `onnxruntime v1.28.2` עם תמיכה מורחבת ב-NPU ובהאצלות חומרה (Delegates), כולל Qualcomm QNN ב-Android ואפשרויות CoreML ב-Apple Silicon, אף שספק `"cpu"` נותר קו הבסיס הצפוי והיציב ביותר עבור גרפים פונטיים של VITS.
