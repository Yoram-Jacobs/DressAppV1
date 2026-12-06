# Руководство по мобильной интеграции Piper TTS (Piper v1.8.0 и Sherpa-ONNX v1.13.8)

В этом руководстве описано, как интегрировать **Piper TTS (`v1.8.0`)** через **`OHF-Voice/piper1-gpl`** и **`Sherpa-ONNX` (`v1.13.8`)** в качестве полностью автономного решения для синтеза речи на устройстве (TTS) в React Native (Expo SDK 57), нативном Android (Kotlin) и нативном iOS (Swift).

> **Базовые версии (декабрь 2026 г.)**
> - **Движок Piper TTS:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), выпущен 4 сентября 2026 г.; PyPI `piper-tts==1.8.0`).
> - **Мобильная среда выполнения Sherpa-ONNX:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), включая **`onnxruntime v1.28.2`**. *(Примечание: в октябре–ноябре 2026 г. также была представлена версия `sherpa-onnx v2.0.x`, тогда как привязки мобильной экосистемы ориентированы на `v1.12.x`–`v1.13.x`.)*
>
> **Реализованная версия DressApp (декабрь 2026 г.):** `apps/mobile` использует **`@siteed/sherpa-onnx.rn@1.3.1`**, который включает нативную среду выполнения Sherpa-ONNX **`v1.13.0`**, загружает голосовые архивы Piper из релиза `tts-models` репозитория `k2-fsa/sherpa-onnx` и озвучивает **иврит и японский системным голосом Android** (`expo-speech`). См. [4. Реализованная мобильная интеграция](#-4-реализованная-мобильная-интеграция-dressapp).

---

## 🏛️ Что нового в Piper `v1.8.0` и архитектура

### Ключевые обновления `v1.8.0`
1. **Потоковая передача с низкой задержкой для разделённых моделей (`libpiper`)**:
   - Модели можно разделить на энкодер и декодер с помощью команды:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     Эта команда создаёт файлы `model.encoder.onnx` и `model.decoder.onnx` (включая поддержку `fp16`-декодера с автоматическим преобразованием латентных представлений `float16`).
   - Когда файлы размещены рядом, `libpiper` (`piper_create`) автоматически обнаруживает их и выполняет перекрывающееся чанковое декодирование, адаптированное к измеренной пропускной способности декодера, снижая **время до первого аудиосигнала до ~0,2 с** вместо ожидания синтеза всей фразы.
2. **Улучшения фонемайзера и строгая валидация**:
   - В `piper.train.infer_torch` добавлен **`HebrewPhonemizer`** (обработка диакритических знаков/огласовок никуд на базе Nakdimon) и нативный **тайский фонемайзер (`TLTK`)**, а также обновлённый встроенный `espeak-ng`.
   - Неподдерживаемые типы фонем теперь вызывают явное исключение `ValueError` вместо скрытого возврата к повреждённому выводу `espeak-ng`.
3. **Многопоточный инференс быстрее примерно в 3 раза (`libpiper`)**:
   - Устранены однопоточные узкие места `onnxruntime` в `libpiper`. Инференс теперь автоматически масштабирует внутриоперационные потоки (intra-op) по производительным ядрам на Apple Silicon и до половины доступных аппаратных потоков на остальных платформах (не более 4).
4. **Исправления для C++ и платформ**:
   - Портирован C++ CLI для `libpiper`, добавлены идентификаторы дикторов по умолчанию для многоголосых моделей, исправлены сбои заголовка WAV при пустом тексте и улучшена сборка DLL для Windows MSVC/MSYS2.

### Сопутствующие голосовые ресурсы
Для синтеза речи на устройстве через Piper + Sherpa-ONNX требуются следующие ресурсы для каждого голоса (размещаются удалённо и загружаются по требованию):
1. **Файл модели (`*.onnx` или разделённые `*.encoder.onnx` + `*.decoder.onnx`)**: Скомпилированные веса нейронной сети VITS.
2. **Файл конфигурации (`*.onnx.json`)**: Метаданные голоса, правила фонем и идентификаторы дикторов.
3. **Файл токенов (`tokens.txt`)**: Сопоставляет фонемы/символы с целочисленными идентификаторами, соответствующими выходным слоям словаря модели.
4. **Файл лексикона (`lexicon.txt`, опционально в зависимости от модели)**: Переопределения «слово → фонемы», разделённые пробелами.
5. **Каталог данных фонемайзера (`espeak-ng-data`)**: Скомпилированные языковые/фонемные ресурсы из `espeak-ng` (или правила Nakdimon для иврита).

#### Примеры форматов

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

### Матрица голосов по умолчанию для 13 языков (DressApp)

При регистрации и смене языка DressApp автоматически сопоставляет язык интерфейса пользователя с голосом по умолчанию. Одиннадцать языков используют автономные голоса Piper; иврит и японский используют системный голос Android (см. [4. Реализованная мобильная интеграция](#-4-реализованная-мобильная-интеграция-dressapp)):

| Локаль | Язык | Идентификатор голоса по умолчанию | Движок | Примечания |
|---|---|---|---|---|
| `en` | Английский | `en_US-ryan-medium` | Piper (автономный) | Также поддерживается `en_US-amy-low` (женский) |
| `he` | Иврит (`עברית`) | `he_IL-hebrew-medium` | Системный голос Android | Озвучивается голосом `he-il-x-heb-local` через `expo-speech`; модель Piper для иврита требует фонемайзер, которого нет в Sherpa-ONNX |
| `ar` | Арабский (`العربية`) | `ar_JO-kareem-low` | Piper (автономный) | Иорданский арабский (`ar_JO`) |
| `es` | Испанский (`Español`) | `es_ES-carl-medium` | Piper (автономный) | Загружает архив `vits-piper-es_ES-davefx-medium` |
| `fr` | Французский (`Français`) | `fr_FR-siwis-medium` | Piper (автономный) | Заменил `fr_FR-gilles-low`, который звучал неестественно |
| `de` | Немецкий (`Deutsch`) | `de_DE-thorsten-medium` | Piper (автономный) | Стандартный немецкий высокой чёткости |
| `it` | Итальянский (`Italiano`) | `it_IT-riccardo-medium` | Piper (автономный) | Загружает архив `vits-piper-it_IT-riccardo-x_low` |
| `pt` | Португальский (`Português`) | `pt_BR-faber-medium` | Piper (автономный) | Бразильский португальский |
| `nl` | Нидерландский (`Nederlands`) | `nl_NL-alex-medium` | Piper (автономный) | Загружает архив `vits-piper-nl_NL-alex-medium` |
| `ru` | Русский (`Русский`) | `ru_RU-dmitri-medium` | Piper (автономный) | Стандартный русский |
| `zh` | Китайский (`中文`) | `zh_CN-huayan-medium` | Piper (автономный) | Севернокитайский (мандарин) |
| `ja` | Японский (`日本語`) | `ja_JP-koko-medium` | Системный голос Android | Для японского языка не опубликован архив Piper в Sherpa-ONNX |
| `hi` | Хинди (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (автономный) | Загружает архив `vits-piper-hi_IN-rohan-medium` |

### ⚖️ Лицензионные ограничения (App Store / Google Play)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** распространяется под лицензией **GPL-3.0**. Прямая линковка `libpiper` в коммерческий мобильный бинарник с закрытым исходным кодом накладывает обязательства copyleft-лицензии GPL-3.0, если только библиотека не изолирована через границы отдельного процесса/IPC.
* **`k2-fsa/sherpa-onnx`** распространяется под лицензией **Apache-2.0**, что делает её базовую обёртку на C++/ONNX Runtime Mobile удобной для коммерческих приложений. Однако если выбранный голос опирается на **`espeak-ng-data`** (`espeak-ng` под **GPL-3.0**) или чекпоинты голосов под лицензиями GPL/CC-BY-NC, перед коммерческим распространением проверьте лицензии как фонемайзера, так и конкретной голосовой модели на Hugging Face (`rhasspy/piper-voices`).

---

## ⚛️ 1. Аудит привязок React Native / Expo (Expo SDK 57 / RN 0.86.3)

DressApp Mobile (`apps/mobile`) работает на **Expo SDK `~57.0.20`** с **React Native `0.86.3`** (включена Новая архитектура / New Architecture). Поскольку Sherpa-ONNX включает нативные бинарные файлы C++ / ONNX Runtime, **он не может работать в Expo Go** — любая интеграция с React Native требует **EAS Dev Client / `npx expo prebuild`** (пересборки нативных бинарников).

### Сравнение обёрток (соответствие `v1.13.x`)

| Пакет | Сопровождающий | Архитектура и платформы | Соответствие upstream `sherpa-onnx` | Статус для DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | **TurboModule** новой архитектуры RN + встроенный **конфиг-плагин Expo** (`iOS`, `Android`) | Зафиксирован на **`v1.12.x`** (напр., `1.12.35`); **ещё не обновлён до `v1.13.x`** | **Рекомендуемый основной кандидат** для нативных мобильных приложений после выхода `v1.13.x` (или уже применим на `v1.12.x` для моделей Piper VITS) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Модуль Expo/RN (`iOS`, `Android`, **Web WASM**), работает в паре с `@siteed/audio-studio` | Пакет npm `v1.3.1` включает upstream-бинарники `v1.13.0` | **Принят в DressApp** (`1.3.1`); требует исправления через `patch-package`, описанного в разделе 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Устаревший bare RN-мост (`iOS`, `Android`) | Отстаёт от `v1.13.x` (последняя активность в янв. 2026 г.; открытые баги с ресурсами Expo) | **Устарел / Не рекомендуется** для DressApp |

### Паттерн Expo SDK 57 (`expo-file-system` + обёртка Sherpa-ONNX)

Загружайте и распаковывайте голосовые модели по требованию в `FileSystem.documentDirectory` (никогда не встраивайте крупные чекпоинты `.onnx` в сам бинарник):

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

## 🤖 2. Нативный Android (Kotlin) — `sherpa-onnx v1.13.8`

Артефакты `k2-fsa/sherpa-onnx` для Android распространяются через **JitPack** или в виде готовых `.aar`-архивов на странице [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (с опциональной статической линковкой `onnxruntime v1.28.2`).

### Настройка Gradle (JitPack)

В `settings.gradle.kts`:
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

В `app/build.gradle.kts`:
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### Базовая обёртка на Kotlin (`kotlin-api/Tts.kt`)

В `v1.13.x` конфигурация `OfflineTtsVitsModelConfig` вложена внутрь `OfflineTtsModelConfig`, которая передаётся в `OfflineTtsConfig`, а `OfflineTts` принимает `(assetManager, config)` (`assetManager = null` при загрузке скачанных моделей по путям файловой системы, например `context.filesDir`, или `context.assets` при загрузке из ресурсов APK):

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

## 🍏 3. Нативный iOS (Swift) — `sherpa-onnx v1.13.8`

### Варианты распространения
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` поставляется с корневым файлом `Package.swift` (включая исправления для таргетов и примеров iOS в SPM, добавленные начиная с `v1.13.6+`), что позволяет подключать пакет напрямую через Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: Соберите универсальные срезы локально на macOS и встройте `sherpa-onnx.xcframework` + `onnxruntime.xcframework` с заголовочным bridging-файлом C. *(При архивировании для App Store Connect удалите срезы симулятора `x86_64` / `arm64-simulator`, если встраиваете фреймворки вручную.)*

### Базовая обёртка на Swift (`SherpaOnnxOfflineTts`)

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

## 🧩 4. Реализованная мобильная интеграция (DressApp)

В этом разделе зафиксировано, как `apps/mobile` работает на практике, включая проблемы, выявленные при тестировании на физическом смартфоне Android.

### Карта кода
| Файл | Назначение |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Сервис-синглтон: загружает и распаковывает архивы Piper, инициализирует один экземпляр `OfflineTts`, озвучивает, останавливает воспроизведение, очищает голоса; направляет иврит и японский на системный голос Android |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | Кнопка **Play reply** / **Stop speaking** на сообщениях ассистента |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Offline Piper TTS Test Bench** с отдельным чипом для каждого языка (**Me → More → Developer & Cache Tools**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | Исправление `patch-package`, применяемое при каждой установке зависимостей (см. ниже) |

### Маршрутизация голосов
1. Идентификаторы голосов, начинающиеся с `he` или `ja`, озвучиваются системным движком Android через `expo-speech` (`Speech.speak`). Для иврита используется голос `he-il-x-heb-local`, выбранный на слух на тестовом телефоне. Если этот голос отсутствует, приложение переключается на голос с пометкой мужского, а затем — на пониженную высоту тона (`0.8`).
2. Любой другой идентификатор голоса ищется в `PIPER_VOICE_ARCHIVES`, однократно загружается с `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (около 25–64 МБ), распаковывается в `documentDirectory/piper-voices/` и воспроизводится через один постоянный экземпляр `OfflineTts`.
3. Если голосовые данные для иврита или японского не установлены на телефоне, приложение показывает ошибку со ссылкой на **Android Settings → System → Languages → Text-to-speech output**.

### Извлечённые уроки (прочтите перед изменением голосов)
* **Почему для иврита не используется Piper.** Модель сообщества для иврита (`thewh1teagle/piper-he-noa`) объявляет `phoneme_type: "hebrew"` в своём `.onnx.json`: она обучалась на фонемах отдельного фонемайзера для иврита, а не `espeak-ng`. Sherpa-ONNX предоставляет только `espeak-ng`, поэтому модель получала неверные входные данные и воспроизводила неразборчивую речь. Безопасно использовать только модели с типом фонем `espeak`.
* **Имена архивов должны существовать.** Итальянский и нидерландский языки указывали на архивы, которые никогда не публиковались (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Перед добавлением голоса всегда проверяйте список ассетов релиза `tts-models`.
* **Файлу `tokens.txt` требуются переводы строк LF.** Sherpa-ONNX некорректно считывает первую строку (токен пробела), если она заканчивается на `\r\n`, дважды регистрирует цифру `3` и аварийно завершает приложение с ошибкой `Duplicated token 3`. Записывайте `tokens.txt` только с `\n`.
* **Kotlin-обёртка `@siteed/sherpa-onnx.rn@1.3.1` устарела.** Её нативная библиотека — Sherpa-ONNX `v1.13.0`, которая ожидает `OfflineTtsZipVoiceModelConfig` и `OfflineTtsSupertonicModelConfig` в `OfflineTtsModelConfig`; в файле `Tts.kt` обёртки их не было, поэтому первый вызов синтеза падал с `ClassNotFoundException`. Патч добавляет оба класса и автоматически применяется через `patch-package` (`postinstall` в `apps/mobile/package.json`).
* **Версия NDK.** Сборка Android использует `ndkVersion = "27.0.12077973"` в `apps/mobile/android/build.gradle`. В NDK `27.1.12297006` отсутствовал файл `libc.so`, из-за чего ломался шаг CMake для `react-native-worklets`.
* **Без Expo Go.** Приложению требуется нативная сборка Dev Client.
* **Clear Voices удаляет все загруженные голоса**, включая голоса, скопированные вручную во время тестирования.

### Чек-лист тестирования
1. Установите отладочную сборку на телефон Android и откройте **Me → More → Developer & Cache Tools**.
2. Выберите каждый языковой чип и нажмите **Test Offline Piper TTS**. Языки Piper загружаются при первом использовании, поэтому используйте Wi-Fi.
3. Для иврита и японского убедитесь, что установлены голосовые данные Google Speech Services.
4. В разделе **Stylist** нажмите **Play reply** на сообщении ассистента на каждом языке.

---

## ⚠️ Обязательный инженерный чек-лист для продакшена

* **Управление памятью и синглтоны**: Никогда не создавайте экземпляр `OfflineTts` при каждом вызове озвучивания. Повторная загрузка графов `.onnx` в оперативную память вызывает аварийное завершение из-за нехватки памяти (OOM) на Android или принудительное закрытие процессом Jetsam на iOS. Всегда оборачивайте `OfflineTts` в единый постоянный экземпляр Singleton.
* **Потоковая передача и воспроизведение с низкой задержкой**: Стандартный синтез VITS выдаёт PCM-массивы для целых предложений; сочетайте разбиение по границам предложений с **разделёнными моделями Piper `v1.8.0`** (`encoder.onnx` + `decoder.onnx`) там, где используется `libpiper`, снижая задержку до первого аудиосигнала до ~0,2 с.
* **Привязка к AV Foundation (iOS)**: Преобразуйте сгенерированные PCM-сэмплы `[Float]` и значение `sampleRate` в `AVAudioPCMBuffer`, планируемый на `AVAudioEngine` / `AVAudioPlayerNode` для бесшовного воспроизведения без пауз.
* **Фоновая загрузка ресурсов**: Загружайте голосовые архивы (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) по требованию с CDN или Hugging Face (`rhasspy/piper-voices`) с помощью API фоновой загрузки (фоновые задачи `expo-file-system` или `react-native-background-downloader`), чтобы перевод приложения в фоновый режим операционной системой не прерывал многомегабайтные загрузки.
* **Голосовые файлы:** `tokens.txt` должен использовать переводы строк `\n`, а любой URL архива перед добавлением в приложение должен существовать в релизе `tts-models`.
* **Аппаратное ускорение (`v1.13.8`)**: `sherpa-onnx v1.13.8` включает `onnxruntime v1.28.2` с расширенной поддержкой NPU и аппаратных делегатов (включая Qualcomm QNN на Android и опции CoreML на Apple Silicon), хотя `"cpu"` остаётся наиболее предсказуемой базовой конфигурацией для фонемизированных графов VITS.
