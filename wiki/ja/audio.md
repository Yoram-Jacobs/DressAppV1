# DressApp オーディオ・音声アーキテクチャ：STT & TTS ディープダイブ

このドキュメントでは、DressApp エコシステムにおける音声認識（STT：Speech-to-Text）および音声合成（TTS：Text-to-Speech）サブシステムの技術的な詳細、アーキテクチャ分析、およびユーザーガイドを包括的に解説します。サーバー側のマルチモーダル AI パイプラインと、Web・モバイルクライアント側のローカル音声フォールバックの双方について説明します。

---

## 1. エグゼクティブサマリーと提供価値

### ハイレベル概要
DressApp は、AI バーチャルスタイリストとの没入感のあるハンズフリーな会話ループを実現するため、高い耐障害性を備えたデュアルティアのオーディオシステムを統合しています。このシステムは完全な双方向音声をサポートしています。
* **音声認識（STT）**: ユーザーの音声コマンドを文字起こしし、クローゼット検索、コーディネート作成、およびスタイリング提案をガイドします。オンプレミスの Gemma4 サイドカーコンテナと Google ネイティブの Gemini 3.5 Flash-Lite マルチモーダルエンドポイントの間で自動的にルーティングを行います。
* **音声合成（TTS）**: バーチャルスタイリストのコーディネート提案を高品質な音声として合成します。サーバーレベルでは Gemini のネイティブ音声生成機能を活用し、Web 向けの自動クライアント側 Web Speech 合成およびモバイルポッド向けのオンデバイス・オフライン Piper TTS エンジンを備えています。

### アーキテクチャフロー

```mermaid
graph TD
    User([ユーザー]) -->|音声入力| FE[React フロントエンド]
    
    subgraph ClientSide["クライアント側（ブラウザ / モバイル）"]
        FE -->|1. Web Speech API STT| LocalSTT[ローカル音声認識]
        FE -->|2. マイク録音| WebM[音声 Blob: audio/webm]
        LocalSTT -->|テキスト文字起こし| TextQuery[テキスト入力欄]
    end

    WebM -->|POST /api/v1/stylist| API[FastAPI ゲートウェイ]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph BackendServices["バックエンドサービス"]
        API --> STT[STT サービス: EyesSTTService]
        STT -->|オーバーライド設定を確認| Provider{プロバイダー?}
        Provider -->|Gemma| Gemma[Gemma4 サイドカーコンテナ]
        Provider -->|Gemini| GeminiSTT[Gemini 3.5 Flash-Lite マルチモーダル]
        Gemma -->|フォールバック| GeminiSTT
        
        API --> Brain[Stylist Brain サービス]
        Brain -->|テキスト応答| TTS[TTS サービス: GeminiTTSService]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS[Gemini Flash TTS]
    end

    GeminiTTS -->|生音声バイト列| TTS
    TTS -->|Base64 エンコード| API
    API -->|JSON 応答: tts_audio_base64| FE
    
    FE -->|デコード & 再生| Playback[HTML オーディオ / 波形プレーヤー]
    FE -->|サーバー音声なし時のフォールバック| LocalTTS[Web Speech API: speechSynthesis]
```

### ユーザーへの提供価値
* **シームレスな対話**: ユーザーはハンズフリーのまま、コーディネートの悩みを話したり、クローゼットのアイテムを検索したり、着こなしの組み合わせをリクエストしたりできます。
* **低遅延と軽快なレスポンス**: リアルタイムのクライアント側音声認識により、発話と同時に即座に視覚的な文字起こしフィードバックが得られます。
* **フェイルセーフによる堅牢性**: 専用の Gemma4 モデルが失敗した場合、システムは自動的に Gemini 3.5 Flash-Lite にフォールバックします。また、サーバー側の音声生成に失敗した場合は、ブラウザが即座に Web Speech API を使用してローカルで音声を合成します。
* **プライバシーとオフライン機能**: Piper/Sherpa-ONNX 統合パターンにより、モバイルクライアントアプリは音声生成を完全にオンデバイスで実行でき、サーバー帯域幅を節約しつつユーザーのプライバシーを保護します。

---

## 2. 総合ユーザーマニュアル

### 視覚的インターフェース構成（スタイリストチャットパネル）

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

### モードとワークフローの手順

#### 1. 音声クエリモード（STT 入力）
* **録音を開始する**: スタイリスト入力バーのマイク（`[🎤]`）ボタンをタップします。
* **ブラウザ STT（プライマリ）**: サポートされているブラウザ（Chrome、Safari など）では、システムがマイク権限を要求して `window.SpeechRecognition` を呼び出します。入力バーには中間文字起こし結果がリアルタイムで表示されます。
* **録音／フォールバック（代替手段）**: 音声認識 API を備えていないブラウザ（Firefox デスクトップ版など）では、インターフェースはデフォルトで `MediaRecorder` を介して生の WebM 音声チャンクを録音します。
* **送信する**: 発話が停止すると、テキストクエリが自動的に入力されて送信されます。フォールバック録音が使用された場合、音声バイナリは `MultipartForm` の `voice_audio` フィールドにパッケージ化され、バックエンドで解析されます。

#### 2. 音声応答モード（TTS 出力）
* **自動再生**: AI スタイリストがリクエストを処理した後、サーバー音声が生成されていれば応答が自動的に再生されます。
* **手動リプレイ**: 各 AI メッセージカードには **Play reply**（または **השמע תשובה** などのローカライズ表記）という動的ボタンが表示されます。Web 版ではこれをクリックすると合成された音声が再度ストリーミング再生され、モバイルアプリではオンデバイスで応答を読み上げます（オフラインの Piper 音声、またはヘブライ語と日本語の場合は Android システム音声）。
* **停止の切り替え**: 音声の再生中にボタンをもう一度クリックすると、音声ストリームが即座に停止します。

### エラーハンドリングとユーザーフィードバック
* **マイク権限の拒否**: フロントエンドが権限エラーを捕捉し、ブラウザ設定でマイクへのアクセスを有効にするよう案内するトースト通知を表示します。
* **非対応ブラウザでのフォールバック**: ブラウザがネイティブの音声認識に対応していない場合、UI は安全に通常のテキスト入力へとフォールバックします。
* **TTS の無音障害**: 音声合成に失敗した場合、コンソールトレースに障害ログが出力され、ボタンがロック状態のままにならないよう音声ボタンは待機状態（idle）にリセットされます。

---

## 3. 技術スタックと機能ディープダイブ

### コアオーケストレーションと AI／ロジック

#### デュアルティア音声認識（`stt_service.py`）
バックエンドのオーケストレーターは `EyesSTTService` を使用し、堅牢でフェイルセーフな二重経路の文字起こしシステムを実装しています。
1. **専用コンテナ経路（Gemma4）**: `EYES_PROVIDER=gemma` が有効な場合、サービスは音声ファイルを含む `POST` リクエストを Gemma4 コンテナスペース（`EYES_GEMMA_SPACE_URL`）に送信します。
2. **ネイティブマルチモーダル経路（Gemini 3.5 Flash-Lite）**: Gemma コンテナが失敗するかバイパスされた場合、`GeminiSTTService` が処理を引き継ぎます。音声バイト列はインラインのマルチモーダルオブジェクトに変換され、Gemini によって直接処理されます。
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

#### マルチモーダルサーバー側 TTS（`tts_service.py`）
DressApp はサードパーティのクラウド音声 API に依存せず、**Gemini Flash TTS**（`gemini-3.8-flash-tts`）のネイティブ音声合成機能を活用しています。
* **オーディオモデル設定**: リクエストは Gemini に対して明示的に音声形式での応答を要求します。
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
* **ペイロード抽出**: バックエンドは候補の `inline_data.data` パートから返された音声バイト列を抽出し、Base64 にエンコードしてフロントエンドへ返却します。

---

### データおよびコンテキストパイプライン

#### バックエンド API パイプライン（`logic.py`）
スタイリストクエリがバックエンドに到達すると、以下の処理が実行されます。
1. `logic.py` が `voice_audio` の有無を確認します。含まれている場合は `stt_service.transcribe` を呼び出して音声をテキストの文字起こしに変換します。
2. 文字起こしされたテキストは Stylist Brain によって処理され、コンテキストに即したおすすめ提案が生成されます。
3. 生成されたテキストは、ユーザーの希望する音声設定を使用して `tts_service.speak_to_bytes` に渡されます。
4. 出力されたバイト列は Base64 に変換され、`tts_audio_base64` として返されます。
5. パフォーマンス監視のため、各ステージでレイテンシ（`whisper_ms`、`stylist_brain_ms`、`tts_ms`）が記録されます。

---

### フロントエンドとクライアントアーキテクチャ

#### Web Speech API ラッパー（`speech.js`）
* **BCP-47 マッピング**: フロントエンドはローカルの 2 文字言語コードを完全な BCP-47 コード（例：`he` -> `he-IL`、`ar` -> `ar-SA`）にマッピングし、適切な地域の音声合成ボイスを取得します。
* **ボイス読み込みの保証**: Chrome や Safari ではシステムネイティブのボイスが非同期で読み込まれます。フロントエンドは `voiceschanged` イベントを Promise でラップしたリスナーを使ってボイスを事前準備します。
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **ボイスマッチングの階層**: 正確な地域ボイスが見つからない場合は、親言語プレフィックスまたは単一言語コードへフォールバックし、それでも見つからない場合に標準の英語をデフォルトとします。

#### ローカル TTS フォールバック
バックエンドが `tts_audio_base64` を返さない（または null である）場合、フロントエンドはクライアントブラウザのネイティブ音声合成エンジンを利用します。
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### オンデバイス Piper オフライン TTS ブループリント（モバイルクライアントポッド）
オフライン動作のためにサーバーをバイパスする必要があるモバイルプラットフォーム（Expo / React Native、ネイティブ Android、ネイティブ iOS）向けには、以下の構成を採用しています。
* **エンジンおよびランタイムベースライン**: **Piper TTS `v1.8.0`**（[`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)）および **Sherpa-ONNX `v1.13.8`**（`k2-fsa/sherpa-onnx`、`onnxruntime v1.28.2` 同梱）を対象としています。
* **Piper `v1.8.0` の機能**: 分割モデルストリーミング（`model.encoder.onnx` + `model.decoder.onnx`、`libpiper` 使用時の初回音声出力遅延は約 0.2 秒）、`HebrewPhonemizer`（Nakdimon ベースの発音区別符号／ニクダー処理）、ネイティブタイ語（`TLTK`）、厳格な `ValueError` 音素バリデーション、および約 3 倍高速なマルチスレッド `onnxruntime` 実行に対応しています。
* **Sherpa-ONNX `v1.13.8` モバイルバインディング**:
  * **React Native / Expo（SDK 57、RN 0.86.3）**: **EAS Dev Client / `npx expo prebuild`** が必要です（Expo Go 不可）。主要な TurboModule 候補は `react-native-sherpa-onnx`（`XDcobra`、Expo Config Plugin 同梱、現在 `v1.12.x` に固定）、またはクロスプラットフォームの `@siteed/sherpa-onnx.rn`（`v1.3.1`、iOS/Android/Web WASM 対応）です。
  * **ネイティブ Android（Kotlin）**: JitPack の `com.github.k2-fsa:sherpa-onnx:v1.13.8` を使用し、`OfflineTtsModelConfig` -> `OfflineTtsConfig` 内に `OfflineTtsVitsModelConfig` を組み込みます。
  * **ネイティブ iOS（Swift）**: `SherpaOnnxOfflineTtsConfig` を使用して Swift Package Manager（`Package.swift`、`v1.13.6+` で iOS SPM 修正済み）または `.xcframework`（`./build-ios.sh`）で統合します。
* **コンポーネントアーキテクチャ**:
  1. **モデルと設定（`*.onnx` または分割された `*.encoder.onnx` + `*.decoder.onnx`、`*.onnx.json`）**: オンデマンドでダウンロードされる事前学習済み音声ウェイトです。
  2. **トークン（`tokens.txt`）**: 音素を特定のモデル出力レイヤーにマッピングします。
  3. **レキシコン（`lexicon.txt`、任意）**: 単語を直接発音記号にマッピングします。
  4. **音素化器（`espeak-ng-data`）**: オンデバイスで言語固有の音素変換を実行するコンパイル済みアセットです。
* **13 言語デフォルトマッピング**: アプリは登録時や言語切り替え時に `preferred_voice_id` を自動設定するため、ドロップダウンでの手動設定は不要です。11 言語はオフラインの Piper 音声を使用し、ヘブライ語と日本語は Android システム音声（`expo-speech`）を使用します。
  * **英語（`en`）**: `en_US-ryan-medium`（Piper）
  * **ヘブライ語（`he`）**: `he_IL-hebrew-medium`（Android システム音声 `he-il-x-heb-local`；ヘブライ語 Piper モデルは Sherpa-ONNX に含まれていない音素化器を必要とします）
  * **アラビア語（`ar`）**: `ar_JO-kareem-low`（Piper）
  * **スペイン語（`es`）**: `es_ES-carl-medium`（Piper）
  * **フランス語（`fr`）**: `fr_FR-siwis-medium`（Piper）
  * **ドイツ語（`de`）**: `de_DE-thorsten-medium`（Piper）
  * **イタリア語（`it`）**: `it_IT-riccardo-medium`（Piper）
  * **ポルトガル語（`pt`）**: `pt_BR-faber-medium`（Piper）
  * **オランダ語（`nl`）**: `nl_NL-alex-medium`（Piper）
  * **ロシア語（`ru`）**: `ru_RU-dmitri-medium`（Piper）
  * **中国語（`zh`）**: `zh_CN-huayan-medium`（Piper）
  * **日本語（`ja`）**: `ja_JP-koko-medium`（Android システム音声；Piper アーカイブは未公開）
  * **ヒンディー語（`hi`）**: `hi_IN-rohan-medium`（Piper）
* **`apps/mobile` の出荷実装**: アプリは `@siteed/sherpa-onnx.rn@1.3.1`（Sherpa-ONNX ランタイム `v1.13.0`）を使用し、Kotlin の `Tts.kt` に対する `patch-package` 修正を適用しています。音声アーカイブは `k2-fsa/sherpa-onnx` の `tts-models` リリースから初回のみダウンロードされます。コードマップ、得られた教訓、テストチェックリストについては、`piper_integration.md` のセクション 4 を参照してください。
