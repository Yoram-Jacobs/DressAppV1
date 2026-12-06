# DressApp 音频与语音架构：STT 与 TTS 深度解析

本文档对 DressApp 生态系统中语音转文本（STT）与文本转语音（TTS）子系统进行全面的技术拆解、架构分析及使用说明，涵盖服务端多模态 AI 管线以及 Web/移动端客户端本地语音回退方案。

---

## 1. 摘要与核心价值

### 高层概览
DressApp 集成了双层、高韧性的音频系统，旨在提供与 AI 虚拟造型师的沉浸式、免手操作对话闭环。该系统支持完整的双向语音交互：
* **语音转文本（STT）**：转录用户的语音指令，以引导衣橱查询、穿搭生成和造型建议。系统会自动在本地部署的 Gemma4 Sidecar 容器与 Google 原生 Gemini 3.5 Flash-Lite 多模态端点之间进行路由。
* **文本转语音（TTS）**：将虚拟造型师的穿搭建议合成为高质量语音音频。它在服务端利用 Gemini 的原生音频生成能力，同时为 Web 端提供自动客户端 Web Speech 合成，并为移动端提供端侧离线 Piper TTS 引擎。

### 架构流程

```mermaid
graph TD
    User([用户]) -->|语音输入| FE[React 前端]
    
    subgraph ClientSide["客户端（浏览器 / 移动端）"]
        FE -->|1. Web Speech API STT| LocalSTT[本地语音识别]
        FE -->|2. 麦克风录制| WebM[音频 Blob: audio/webm]
        LocalSTT -->|文本转录| TextQuery[文本输入框]
    end

    WebM -->|POST /api/v1/stylist| API[FastAPI 网关]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph BackendServices["后端服务"]
        API --> STT[STT 服务: EyesSTTService]
        STT -->|检查覆盖配置| Provider{提供商?}
        Provider -->|Gemma| Gemma[Gemma4 Sidecar 容器]
        Provider -->|Gemini| GeminiSTT[Gemini 3.5 Flash-Lite 多模态]
        Gemma -->|回退| GeminiSTT
        
        API --> Brain[Stylist Brain 服务]
        Brain -->|文本响应| TTS[TTS 服务: GeminiTTSService]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS[Gemini Flash TTS]
    end

    GeminiTTS -->|原始音频字节| TTS
    TTS -->|Base64 编码| API
    API -->|JSON 响应: tts_audio_base64| FE
    
    FE -->|解码并播放| Playback[HTML 音频 / 波形播放器]
    FE -->|无服务端音频时回退| LocalTTS[Web Speech API: speechSynthesis]
```

### 用户价值
* **无摩擦交互**：用户无需手动输入，即可直接通过语音描述穿搭需求、查询衣橱单品并请求搭配方案。
* **低延迟与高响应速度**：实时客户端语音识别在用户说话的同时提供即时的可视化转录反馈。
* **故障安全与高鲁棒性**：若专用的 Gemma4 模型不可用，系统会自动回退至 Gemini 3.5 Flash-Lite；若服务端语音生成失败，浏览器会立即使用 Web Speech API 在本地合成语音。
* **隐私与离线能力**：Piper/Sherpa-ONNX 集成模式可确保移动客户端应用完全在端侧运行语音生成，节省服务器带宽并保护用户隐私。

---

## 2. 综合使用指南

### 可视化界面拓扑（造型师聊天面板）

```text
+---------------------------------------------------------+
| [<-] AI Stylist                      [Session List] [ ] |
+---------------------------------------------------------+
|                                                         |
|  (AI) Here is an elegant outfit recommendation...       |
|      [================== Waveform Player ============]  |
|                                                         |
|  (User) "What shoes go well with these green sneakers?" |
|                                                         |
|  (AI) I suggest styling them with beige chinos.         |
|      +-------------------------------------------+      |
|      | [Volume Icon] Play reply (השמע תשובה)     |      |
|      +-------------------------------------------+      |
|                                                         |
+---------------------------------------------------------+
| [📷] [🎤 Hold/Tap to Speak] [ Type your message...  ] [>]|
+---------------------------------------------------------+
```

### 模式与操作流程说明

#### 1. 语音查询模式（语音转文本输入）
* **开始录音**：用户点击造型师输入栏中的麦克风（`[🎤]`）按钮。
* **浏览器 STT（首选）**：在受支持的浏览器（如 Chrome、Safari）中，系统会请求麦克风权限并调用 `window.SpeechRecognition`。实时中间转录结果会同步显示在输入框中。
* **录音/回退（备选）**：在缺少语音识别 API 的浏览器（如 Firefox 桌面版）上，界面会默认通过 `MediaRecorder` 录制原始 WebM 音频分块。
* **提交**：语音停止后，文本查询会自动填充并发送。若使用了回退录音，音频二进制文件会被打包到 `MultipartForm` 的 `voice_audio` 字段中并在后端进行分析。

#### 2. 语音回复模式（文本转语音输出）
* **自动播放**：AI 造型师处理完请求后，如果生成了服务端音频，回复会自动播放。
* **手动重播**：每条 AI 消息卡片都包含一个名为 **Play reply**（或本地化变体，如 **השמע תשובה**）的动态按钮。在 Web 端，点击它会再次流式播放合成的音频；在移动应用中，它会在端侧朗读回复（离线 Piper 语音，或针对希伯来语和日语使用 Android 系统语音）。
* **点击停止**：在音频播放期间再次点击该按钮，会立即中断音频流。

### 错误处理与用户反馈
* **麦克风权限被拒**：前端会捕获权限错误并弹出轻提示（Toast），指导用户在浏览器设置中开启麦克风访问权限。
* **不支持的浏览器回退**：若浏览器缺少原生识别能力，UI 会安全回退为标准文本输入模式。
* **文本转语音静默失败**：如果语音合成失败，系统会在控制台记录错误堆栈，并将语音按钮重置为空闲状态，防止按钮卡死。

---

## 3. 技术栈与能力深度解析

### 核心编排与 AI/逻辑

#### 双层语音转文本（`stt_service.py`）
后端编排器使用 `EyesSTTService` 实现了一套高可靠、故障安全的双路径转录系统：
1. **专用容器路径（Gemma4）**：当启用 `EYES_PROVIDER=gemma` 时，服务会向 Gemma4 容器空间（`EYES_GEMMA_SPACE_URL`）发起携带音频文件的 `POST` 请求。
2. **原生多模态路径（Gemini 3.5 Flash-Lite）**：若 Gemma 容器失败或被旁路，则由 `GeminiSTTService` 接管。音频字节会被封装为内联多模态对象并直接交由 Gemini 处理：
   ```python
   # Gemini STT transcription request configuration
   text = await client.vision(
       user_parts=[
           "Transcribe this audio precisely. Output ONLY the raw transcription text in the language it was spoken. Do not add any introductory or concluding text, formatting, or commentary.",
           (audio_bytes, content_type)
       ],
       temperature=0.0,
   )
   ```

#### 多模态服务端 TTS（`tts_service.py`）
DressApp 不依赖第三方云音频 API，而是直接利用 **Gemini Flash TTS**（`gemini-3.8-flash-tts`）的原生语音合成能力：
* **音频模型配置**：请求明确要求 Gemini 以音频格式返回响应：
  ```python
  config = {
      "response_modalities": ["AUDIO"],
      "speech_config": {
          "voice_config": {
              "prebuilt_voice_config": {
                  "voice_name": voice_name  # puck, aoede (female), charon (male)
              }
          }
      }
  }
  ```
* **载荷提取**：后端从候选项的 `inline_data.data` 部分提取返回的音频字节，将其编码为 Base64 后返回给前端。

---

### 数据与上下文管线

#### 后端 API 管线（`logic.py`）
当造型师查询请求到达后端时：
1. `logic.py` 检查是否提供了 `voice_audio`。若有，则调用 `stt_service.transcribe` 将音频解析为文本转录结果。
2. 转录文本交由 Stylist Brain 处理，生成结合上下文的穿搭建议。
3. 生成的文本会使用用户的首选音色传入 `tts_service.speak_to_bytes`。
4. 输出的字节会转换为 Base64 并通过 `tts_audio_base64` 字段返回。
5. 每个阶段都会记录延迟指标（`whisper_ms`、`stylist_brain_ms`、`tts_ms`）以便监控性能。

---

### 前端与客户端架构

#### Web Speech API 封装（`speech.js`）
* **BCP-47 映射**：前端会将本地 2 位语言代码映射为完整的 BCP-47 区域代码（例如 `he` -> `he-IL`、`ar` -> `ar-SA`），以获取正确的地区语音合成音色。
* **确保音色已加载**：Chrome 和 Safari 会异步加载系统原生音色。前端通过封装 `voiceschanged` 事件的 Promise 监听器来预热音色列表：
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **音色匹配优先级**：如果缺少精确的地区音色，系统会依次回退至父语言前缀或纯语言代码，最后才默认使用标准英语。

#### 本地 TTS 回退
如果后端未返回 `tts_audio_base64`（或为 null），前端会调用客户端浏览器的原生文本转语音引擎：
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### 端侧 Piper 离线 TTS 蓝图（移动端应用）
针对需要绕过服务器以支持离线运行的移动端平台（Expo / React Native、原生 Android 与原生 iOS）：
* **引擎与运行时基线**：面向 **Piper TTS `v1.8.0`**（[`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)）与 **Sherpa-ONNX `v1.13.8`**（`k2-fsa/sherpa-onnx`，内置 `onnxruntime v1.28.2`）。
* **Piper `v1.8.0` 能力**：支持拆分模型流式合成（`model.encoder.onnx` + `model.decoder.onnx`，在 `libpiper` 中首包音频延迟约 0.2 秒）、`HebrewPhonemizer`（基于 Nakdimon 的变音符号/元音符号 niqqud）、原生泰语支持（`TLTK`）、严格的 `ValueError` 音素校验，以及约 3 倍速的多线程 `onnxruntime` 推理。
* **Sherpa-ONNX `v1.13.8` 移动端绑定**：
  * **React Native / Expo（SDK 57，RN 0.86.3）**：需要使用 **EAS Dev Client / `npx expo prebuild`**（不支持 Expo Go）。首选 TurboModule 方案为 `react-native-sherpa-onnx`（`XDcobra`，含 Expo 配置插件，当前锁定在 `v1.12.x`），或者选用跨平台的 `@siteed/sherpa-onnx.rn`（`v1.3.1`，支持 iOS/Android/Web WASM）。
  * **原生 Android（Kotlin）**：通过 JitPack 引入 `com.github.k2-fsa:sherpa-onnx:v1.13.8`，在 `OfflineTtsModelConfig` -> `OfflineTtsConfig` 中嵌套使用 `OfflineTtsVitsModelConfig`。
  * **原生 iOS（Swift）**：使用 Swift Package Manager（`Package.swift`，`v1.13.6+` 中包含 iOS SPM 修复）或 `.xcframework`（`./build-ios.sh`），并配置 `SherpaOnnxOfflineTtsConfig`。
* **组件架构**：
  1. **模型与配置（`*.onnx` 或拆分后的 `*.encoder.onnx` + `*.decoder.onnx`、`*.onnx.json`）**：按需下载的预训练语音权重。
  2. **词元（`tokens.txt`）**：将音素映射到特定的模型输出层。
  3. **词典（`lexicon.txt`，可选）**：将单词直接映射到音素读音。
  4. **音素化器（`espeak-ng-data`）**：用于在端侧执行特定语言音素转换的已编译资源。
* **13 种语言默认映射**：应用会在注册或切换语言时自动设置 `preferred_voice_id`，无需手动从下拉框选择配置。其中 11 种语言使用离线 Piper 语音，希伯来语和日语使用 Android 系统语音（`expo-speech`）：
  * **英语（`en`）**：`en_US-ryan-medium`（Piper）
  * **希伯来语（`he`）**：`he_IL-hebrew-medium`（Android 系统语音 `he-il-x-heb-local`；希伯来语 Piper 模型需要 Sherpa-ONNX 未包含的音素化器）
  * **阿拉伯语（`ar`）**：`ar_JO-kareem-low`（Piper）
  * **西班牙语（`es`）**：`es_ES-carl-medium`（Piper）
  * **法语（`fr`）**：`fr_FR-siwis-medium`（Piper）
  * **德语（`de`）**：`de_DE-thorsten-medium`（Piper）
  * **意大利语（`it`）**：`it_IT-riccardo-medium`（Piper）
  * **葡萄牙语（`pt`）**：`pt_BR-faber-medium`（Piper）
  * **荷兰语（`nl`）**：`nl_NL-alex-medium`（Piper）
  * **俄语（`ru`）**：`ru_RU-dmitri-medium`（Piper）
  * **中文（`zh`）**：`zh_CN-huayan-medium`（Piper）
  * **日语（`ja`）**：`ja_JP-koko-medium`（Android 系统语音；尚未发布 Piper 归档包）
  * **印地语（`hi`）**：`hi_IN-rohan-medium`（Piper）
* **`apps/mobile` 中的已发布实现**：应用使用 `@siteed/sherpa-onnx.rn@1.3.1`（Sherpa-ONNX 运行时 `v1.13.0`），并对其 Kotlin `Tts.kt` 应用了 `patch-package` 修复。语音归档包会从 `k2-fsa/sherpa-onnx` 的 `tts-models` 发布页下载一次。有关代码映射、经验教训和测试检查清单，请参阅 `piper_integration.md` 第 4 节。
