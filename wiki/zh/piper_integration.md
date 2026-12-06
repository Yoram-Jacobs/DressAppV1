# Piper TTS 移动端集成指南（Piper v1.8.0 与 Sherpa-ONNX v1.13.8）

本文档介绍如何通过 **`OHF-Voice/piper1-gpl`** 和 **`Sherpa-ONNX`（`v1.13.8`）** 集成 **Piper TTS（`v1.8.0`）**，在 React Native（Expo SDK 57）、原生 Android（Kotlin）和原生 iOS（Swift）中构建 100% 离线、端侧运行的文本转语音（TTS）解决方案。

> **版本基线（2026 年 12 月）**
> - **Piper TTS 引擎：** **`v1.8.0`**（[`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)，发布于 2026 年 9 月 4 日；PyPI `piper-tts==1.8.0`）。
> - **Sherpa-ONNX 移动运行时：** **`v1.13.8`**（[`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)），内置 **`onnxruntime v1.28.2`**。*（注：`sherpa-onnx v2.0.x` 也已于 2026 年 10 月至 11 月推出，而移动端生态绑定目前面向 `v1.12.x`–`v1.13.x`。）*
>
> **已发布的 DressApp 版本（2026 年 12 月）：** `apps/mobile` 使用 **`@siteed/sherpa-onnx.rn@1.3.1`**（内置 Sherpa-ONNX 原生运行时 **`v1.13.0`**），从 `k2-fsa/sherpa-onnx` 的 `tts-models` 发布页加载 Piper 语音归档包，并使用 **Android 系统语音**（`expo-speech`）朗读**希伯来语和日语**。请参阅 [4. 已发布的移动端实现（DressApp）](#-4-已发布的移动端实现dressapp)。

---

## 🏛️ Piper `v1.8.0` 新特性与架构

### `v1.8.0` 核心升级
1. **拆分模型的低延迟流式合成（`libpiper`）**：
   - 可使用以下命令将模型拆分为编码器和解码器：
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     该命令会输出 `model.encoder.onnx` 和 `model.decoder.onnx`（包括支持自动 `float16` 潜变量转换的 `fp16` 解码器）。
   - 当这两个文件放在一起时，`libpiper`（`piper_create`）会自动检测到它们，并根据实测解码器吞吐量执行重叠分块解码，将**首包音频延迟降至约 0.2 秒**，无需等待整句合成完成。
2. **音素化器升级与严格校验**：
   - 在 `piper.train.infer_torch` 中新增了 **`HebrewPhonemizer`**（基于 Nakdimon 的希伯来语变音符号/元音符号 niqqud 处理）以及原生**泰语音素化器（`TLTK`）**，并更新了内置的 `espeak-ng`。
   - 遇到不支持的音素类型时，现在会显式抛出 `ValueError`，而不再静默回退到损坏的 `espeak-ng` 输出。
3. **约 3 倍速的多线程推理（`libpiper`）**：
   - 修复了 `libpiper` 中单线程 `onnxruntime` 的性能瓶颈。现在推理会自动将 intra-op 线程数扩展为 Apple Silicon 上的性能核数量，在其他平台上则为可用硬件线程数的一半（上限为 4）。
4. **C++ / 平台修复**：
   - 移植了 `libpiper` C++ CLI，为多说话人语音添加了默认说话人 ID，修复了空文本导致的 WAV 文件头崩溃问题，并改进了 Windows MSVC/MSYS2 DLL 打包。

### 配套语音资源
通过 Piper + Sherpa-ONNX 进行端侧语音合成时，每个语音都需要以下资源文件（托管在远程服务器并按需下载）：
1. **模型文件（`*.onnx`，或拆分后的 `*.encoder.onnx` + `*.decoder.onnx`）**：编译后的 VITS 神经网络权重。
2. **配置文件（`*.onnx.json`）**：语音元数据、音素规则和说话人 ID。
3. **词元文件（`tokens.txt`）**：将音素/字符映射到与模型输出词典层相匹配的整数 ID。
4. **词典文件（`lexicon.txt`，根据模型可选）**：以空格分隔的单词到音素的覆盖映射。
5. **音素化器数据目录（`espeak-ng-data`）**：来自 `espeak-ng` 的已编译语言/音素资源（希伯来语则使用 Nakdimon 规则）。

#### 示例格式

`lexicon.txt`：
```text
a ah
about ah b aw t
dress d r eh s
app ae p
```

`tokens.txt`：
```text
<pad> 0
<bos> 1
<eos> 2
a 3
b 4
ah 5
```

### 13 种语言默认语音矩阵（DressApp）

DressApp 会在用户注册和切换语言时，自动将用户界面语言映射到对应的默认语音。其中 11 种语言使用离线 Piper 语音，希伯来语和日语使用 Android 系统语音（参见 [4. 已发布的移动端实现（DressApp）](#-4-已发布的移动端实现dressapp)）：

| 语言代码 | 语言 | 默认语音 ID | 引擎 | 说明 |
|---|---|---|---|---|
| `en` | 英语（English） | `en_US-ryan-medium` | Piper（离线） | 也支持 `en_US-amy-low`（女声） |
| `he` | 希伯来语（`עברית`） | `he_IL-hebrew-medium` | Android 系统语音 | 通过 `expo-speech` 使用 `he-il-x-heb-local` 朗读；希伯来语 Piper 模型需要 Sherpa-ONNX 未包含的音素化器 |
| `ar` | 阿拉伯语（`العربية`） | `ar_JO-kareem-low` | Piper（离线） | 约旦阿拉伯语（`ar_JO`） |
| `es` | 西班牙语（`Español`） | `es_ES-carl-medium` | Piper（离线） | 下载归档包 `vits-piper-es_ES-davefx-medium` |
| `fr` | 法语（`Français`） | `fr_FR-siwis-medium` | Piper（离线） | 替换了发音失真的 `fr_FR-gilles-low` |
| `de` | 德语（`Deutsch`） | `de_DE-thorsten-medium` | Piper（离线） | 高清晰度标准德语 |
| `it` | 意大利语（`Italiano`） | `it_IT-riccardo-medium` | Piper（离线） | 下载归档包 `vits-piper-it_IT-riccardo-x_low` |
| `pt` | 葡萄牙语（`Português`） | `pt_BR-faber-medium` | Piper（离线） | 巴西葡萄牙语 |
| `nl` | 荷兰语（`Nederlands`） | `nl_NL-alex-medium` | Piper（离线） | 下载归档包 `vits-piper-nl_NL-alex-medium` |
| `ru` | 俄语（`Русский`） | `ru_RU-dmitri-medium` | Piper（离线） | 标准俄语 |
| `zh` | 中文（`中文`） | `zh_CN-huayan-medium` | Piper（离线） | 普通话 |
| `ja` | 日语（`日本語`） | `ja_JP-koko-medium` | Android 系统语音 | 尚未发布日语的 Sherpa-ONNX Piper 归档包 |
| `hi` | 印地语（`हिन्दी`） | `hi_IN-rohan-medium` | Piper（离线） | 下载归档包 `vits-piper-hi_IN-rohan-medium` |

### ⚖️ 许可边界（App Store / Play Store）
* **`OHF-Voice/piper1-gpl`（`piper-tts` / `libpiper`）** 采用 **GPL-3.0** 许可证。除非通过独立进程/IPC 边界进行隔离，否则将 `libpiper` 直接链接到闭源商业移动二进制文件中会触发 GPL-3.0 传染性条款（copyleft）义务。
* **`k2-fsa/sherpa-onnx`** 采用 **Apache-2.0** 许可证，其核心 C++/ONNX Runtime Mobile 封装库对商业应用非常友好。但如果您的语音依赖 **`espeak-ng-data`**（`espeak-ng` 采用 **GPL-3.0**）或 GPL/CC-BY-NC 语音检查点，请在商业分发前前往 Hugging Face（`rhasspy/piper-voices`）核实音素化器和单个语音模型的许可证。

---

## ⚛️ 1. React Native / Expo 绑定审计（Expo SDK 57 / RN 0.86.3）

DressApp 移动端（`apps/mobile`）运行在 **Expo SDK `~57.0.20`** 和 **React Native `0.86.3`**（已启用 New Architecture）之上。由于 Sherpa-ONNX 打包了原生 C++ / ONNX Runtime 二进制文件，**它无法在 Expo Go 中运行**——任何 React Native 集成都需要使用 **EAS Dev Client / `npx expo prebuild`**（重新构建原生二进制文件）。

### 封装库对比（`v1.13.x` 对齐情况）

| 包名 | 维护者 | 架构与平台 | 上游 `sherpa-onnx` 对齐 | DressApp 状态 |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | RN New Architecture **TurboModule** + 内置 **Expo 配置插件**（`iOS`、`Android`） | 锁定在 **`v1.12.x`**（例如 `1.12.35`）；**尚未升级至 `v1.13.x`** | 在 `v1.13.x` 落地后作为原生移动端的**推荐首选方案**（或当前即可在 `v1.12.x` 上用于 Piper VITS 模型） |
| **`@siteed/sherpa-onnx.rn`** | `deeeed`（`audiolab`） | Expo/RN 模块（`iOS`、`Android`、**Web WASM**），可与 `@siteed/audio-studio` 配合使用 | npm `v1.3.1` 内置上游 `v1.13.0` 二进制文件 | **已被 DressApp 采用**（`1.3.1`）；需要第 4 节中说明的 `patch-package` 修复 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | 旧版裸 RN 桥接（`iOS`、`Android`） | 滞后于 `v1.13.x`（最近一次活跃于 2026 年 1 月；存在未解决的 Expo 资源 Bug） | **已弃用 / 不推荐**用于 DressApp |

### Expo SDK 57 模式（`expo-file-system` + Sherpa-ONNX 封装库）

按需下载并将语音模型解压至 `FileSystem.documentDirectory`（切勿将大型 `.onnx` 检查点打包进应用二进制文件中）：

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

## 🤖 2. 原生 Android（Kotlin）— `sherpa-onnx v1.13.8`

`k2-fsa/sherpa-onnx` 的 Android 产物通过 **JitPack** 或 [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) 上的预构建 `.aar` 归档包分发（支持可选的 `onnxruntime v1.28.2` 静态链接）。

### Gradle 配置（JitPack）

在 `settings.gradle.kts` 中：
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

在 `app/build.gradle.kts` 中：
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### 核心 Kotlin 封装（`kotlin-api/Tts.kt`）

在 `v1.13.x` 中，`OfflineTtsVitsModelConfig` 嵌套在 `OfflineTtsModelConfig` 内，后者传递给 `OfflineTtsConfig`，而 `OfflineTts` 接收 `(assetManager, config)`（从 `context.filesDir` 等文件系统路径加载下载的模型时设置 `assetManager = null`；仅当从 APK 内置资源加载时传入 `context.assets`）：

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

## 🍏 3. 原生 iOS（Swift）— `sherpa-onnx v1.13.8`

### 分发方式
1. **Swift Package Manager（`Package.swift`）**：`k2-fsa/sherpa-onnx` 根目录提供了 `Package.swift`（`v1.13.6+` 中已包含 SPM iOS 目标及示例修复），可通过 Xcode -> *Add Package Dependencies*（`https://github.com/k2-fsa/sherpa-onnx`）直接集成。
2. **XCFramework（`./build-ios.sh`）**：在 macOS 上本地构建通用切片，并通过 C 桥接头文件嵌入 `sherpa-onnx.xcframework` + `onnxruntime.xcframework`。*（如需归档提交至 App Store Connect，在手动嵌入时请剥离模拟器 `x86_64` / `arm64-simulator` 切片。）*

### 核心 Swift 封装（`SherpaOnnxOfflineTts`）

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

## 🧩 4. 已发布的移动端实现（DressApp）

本节记录了 `apps/mobile` 当前的实际运行方式，包括在 Android 真机测试期间发现的问题。

### 代码映射
| 文件 | 职责 |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | 单例服务：负责下载并解压 Piper 归档包、初始化唯一的 `OfflineTts` 实例、朗读、停止与清除语音；将希伯来语和日语路由至 Android 系统语音 |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | 助手消息上的 **Play reply** / **Stop speaking** 按钮 |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | 带有各语言选项标签的 **Offline Piper TTS Test Bench**（**Me → More → Developer & Cache Tools**） |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | 每次安装依赖时自动应用的 `patch-package` 修复（见下文） |

### 语音路由
1. 以 `he` 或 `ja` 开头的语音 ID 会通过 `expo-speech`（`Speech.speak`）交由 Android 系统引擎朗读。希伯来语使用在测试手机上人工试听选定的 `he-il-x-heb-local` 语音；若该语音缺失，应用会回退到标记为男声（male）的语音，再其次回退到降低音调（`0.8`）的朗读方式。
2. 其余所有语音 ID 都会在 `PIPER_VOICE_ARCHIVES` 中查找，首次使用时从 `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` 下载一次（约 25–64 MB），解压至 `documentDirectory/piper-voices/`，并通过单一持久化的 `OfflineTts` 实例播放。
3. 若手机未安装希伯来语或日语语音数据，应用会显示错误提示，指引用户前往 **Android 设置 → 系统 → 语言 → 文字转语音输出**（**Android Settings → System → Languages → Text-to-speech output**）。

### 经验教训（更改语音前必读）
* **为什么希伯来语不使用 Piper。** 社区希伯来语模型（`thewh1teagle/piper-he-noa`）在其 `.onnx.json` 中声明了 `phoneme_type: "hebrew"`：它是基于另一套希伯来语音素化器的音素训练的，而非 `espeak-ng`。Sherpa-ONNX 仅提供 `espeak-ng`，导致模型接收到错误输入并产生含糊不清的语音。只有音素类型为 `espeak` 的模型才能安全使用。
* **归档名称必须真实存在。** 意大利语和荷兰语曾指向从未发布的归档包（`riccardo_fasol-x_low`、`nl_NL-mls-medium`）。添加语音前，务必先核对 `tts-models` 发布页的资源列表。
* **`tokens.txt` 必须使用 LF 换行符。** 当第一行（空格词元）以 `\r\n` 结尾时，Sherpa-ONNX 会读取错误，将数字 `3` 注册两次，并因 `Duplicated token 3` 导致应用异常中止。编写 `tokens.txt` 时请仅使用 `\n`。
* **`@siteed/sherpa-onnx.rn@1.3.1` 的 Kotlin 封装已过时。** 其原生库为 Sherpa-ONNX `v1.13.0`，期望在 `OfflineTtsModelConfig` 上存在 `OfflineTtsZipVoiceModelConfig` 和 `OfflineTtsSupertonicModelConfig`；但封装库中的 `Tts.kt` 缺少这两个类，导致首次合成调用时发生 `ClassNotFoundException` 崩溃。该补丁添加了这两个类，并由 `patch-package`（`apps/mobile/package.json` 中的 `postinstall`）自动应用。
* **NDK 版本。** Android 构建在 `apps/mobile/android/build.gradle` 中使用 `ndkVersion = "27.0.12077973"`。NDK `27.1.12297006` 缺少 `libc.so`，导致 `react-native-worklets` 的 CMake 步骤失败。
* **不支持 Expo Go。** 应用需要原生 Dev Client 构建版本。
* **Clear Voices 会删除所有已下载的语音**，包括测试期间手动复制进去的任何语音。

### 测试检查清单
1. 在 Android 手机上安装调试构建版本，并打开 **Me → More → Developer & Cache Tools**。
2. 逐一选择各语言标签并点击 **Test Offline Piper TTS**。Piper 语言会在首次使用时下载，请使用 Wi-Fi。
3. 对于希伯来语和日语，确认已安装 Google 语音服务（Google Speech Services）语音数据。
4. 在 **Stylist** 中，点击每种语言助手消息上的 **Play reply**。

---

## ⚠️ 生产环境必备工程检查清单

* **内存管理与单例模式**：切勿在每次语音调用时实例化 `OfflineTts`。反复将 `.onnx` 计算图加载到内存中会触发 Android OOM 强杀或 iOS Jetsam 终止。请始终将 `OfflineTts` 封装在单一的持久化单例（Singleton）实例中。
* **流式传输与低延迟播放**：标准的 VITS 合成会输出整句 PCM 数组；在使用 `libpiper` 的场景下，将按句边界分块与 **Piper `v1.8.0` 拆分模型**（`encoder.onnx` + `decoder.onnx`）相结合，可将首包音频延迟缩短至约 0.2 秒。
* **AV Foundation 绑定（iOS）**：将生成的 `[Float]` PCM 采样和 `sampleRate` 映射到 `AVAudioPCMBuffer`，并调度到 `AVAudioEngine` / `AVAudioPlayerNode` 上以实现无缝播放。
* **后台资源下载**：使用后台下载 API（`expo-file-system` 后台任务或 `react-native-background-downloader`）从 CDN 或 Hugging Face（`rhasspy/piper-voices`）按需获取语音归档包（`.onnx`、`.onnx.json`、`tokens.txt`、`espeak-ng-data`），以免操作系统挂起应用时中断数兆字节的下载任务。
* **语音文件：** `tokens.txt` 必须使用 `\n` 换行符，且任何归档 URL 在添加到应用之前，必须确认已存在于 `tts-models` 发布页中。
* **硬件加速（`v1.13.8`）**：`sherpa-onnx v1.13.8` 内置了 `onnxruntime v1.28.2`，扩展了 NPU/委托支持（包括 Android 上的 Qualcomm QNN 以及 Apple Silicon 上的 CoreML 选项），不过在 VITS 音素化计算图上，`"cpu"` 依然是最具可预测性的基线方案。
