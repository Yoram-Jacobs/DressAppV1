# Piper TTS モバイル統合ガイド（Piper v1.8.0 & Sherpa-ONNX v1.13.8）

このガイドでは、React Native（Expo SDK 57）、ネイティブ Android（Kotlin）、およびネイティブ iOS（Swift）において、100% オフラインのオンデバイス音声合成（TTS）ソリューションとして **`OHF-Voice/piper1-gpl`** および **`Sherpa-ONNX`（`v1.13.8`）** 経由で **Piper TTS（`v1.8.0`）** を統合する方法を解説します。

> **バージョンベースライン（2026年12月）**
> - **Piper TTS エンジン:** **`v1.8.0`**（[`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)、2026年9月4日リリース；PyPI `piper-tts==1.8.0`）。
> - **Sherpa-ONNX モバイルランタイム:** **`v1.13.8`**（[`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)）、**`onnxruntime v1.28.2`** を同梱。*（注：`sherpa-onnx v2.0.x` も2026年10月〜11月に導入されましたが、モバイルエコシステムのバインディングは主に `v1.12.x`〜`v1.13.x` を対象としています。）*
>
> **出荷版 DressApp（2026年12月）:** `apps/mobile` は **`@siteed/sherpa-onnx.rn@1.3.1`**（Sherpa-ONNX ネイティブランタイム **`v1.13.0`** を同梱）を使用し、`k2-fsa/sherpa-onnx` の `tts-models` リリースから Piper 音声アーカイブを読み込みます。**ヘブライ語と日本語は Android システム音声**（`expo-speech`）で読み上げます。詳細は [4. 出荷版モバイル実装（DressApp）](#-4-出荷版モバイル実装dressapp) を参照してください。

---

## 🏛️ Piper `v1.8.0` の新機能とアーキテクチャ

### `v1.8.0` の主なアップグレード
1. **分割モデルによる低遅延ストリーミング（`libpiper`）**:
   - 以下のコマンドを使用して、モデルをエンコーダーとデコーダーに分割できます。
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     これにより、`model.encoder.onnx` と `model.decoder.onnx`（自動 `float16` 潜在表現変換を備えた `fp16` デコーダー対応を含む）が出力されます。
   - 両ファイルを同じ場所に配置すると、`libpiper`（`piper_create`）が自動的にこれらを検出し、実測されたデコーダースループットに適応したオーバーラップチャンクデコードを実行します。これにより、文全体の合成完了を待つことなく、**最初の音声出力までの時間（Time-to-First-Audio）が約 0.2 秒に短縮されます**。
2. **音素化器（Phonemizer）の強化と厳格なバリデーション**:
   - `piper.train.infer_torch` に **`HebrewPhonemizer`**（Nakdimon ベースのヘブライ語発音区別符号／ニクダー処理）およびネイティブの**タイ語音素化器（`TLTK`）**が追加され、同梱の `espeak-ng` も更新されました。
   - サポートされていない音素タイプに対しては、破損した `espeak-ng` 出力へ暗黙的にフォールバックする代わりに、明示的に `ValueError` を送出するようになりました。
3. **約 3 倍高速なマルチスレッド推論（`libpiper`）**:
   - `libpiper` におけるシングルスレッド `onnxruntime` のボトルネックを解消しました。推論時の intra-op スレッド数は、Apple Silicon ではパフォーマンスコア数に、その他のプラットフォームでは利用可能なハードウェアスレッド数の半分（上限 4）に自動スケーリングされます。
4. **C++ / プラットフォーム修正**:
   - `libpiper` C++ CLI の移植、マルチスピーカー音声向けのデフォルト話者 ID の追加、空テキスト時の WAV ヘッダークラッシュの修正、および Windows MSVC/MSYS2 DLL パッケージングの改善が行われました。

### 付随する音声アセット
Piper + Sherpa-ONNX によるオンデバイス音声合成には、音声ごとに以下のアセットが必要です（リモートでホストし、オンデマンドでダウンロードします）。
1. **モデルファイル（`*.onnx`、または分割された `*.encoder.onnx` + `*.decoder.onnx`）**: コンパイル済みの VITS ニューラルネットワーク重みデータです。
2. **設定ファイル（`*.onnx.json`）**: 音声メタデータ、音素ルール、および話者 ID を含みます。
3. **トークンファイル（`tokens.txt`）**: 音素／文字をモデルの出力辞書レイヤーに対応する整数 ID にマッピングします。
4. **レキシコンファイル（`lexicon.txt`、モデルにより任意）**: スペース区切りの「単語と音素のオーバーライド対応表」です。
5. **音素化器データディレクトリ（`espeak-ng-data`）**: `espeak-ng` からのコンパイル済み言語／音素アセットです（ヘブライ語の場合は Nakdimon ルールを使用します）。

#### フォーマット例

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

### 13 言語デフォルト音声マトリクス（DressApp）

DressApp では、ユーザー登録時および言語切り替え時に、UI 言語をデフォルトの音声へ自動的にマッピングします。11 言語はオフラインの Piper 音声を使用し、ヘブライ語と日本語は Android システム音声を使用します（[4. 出荷版モバイル実装（DressApp）](#-4-出荷版モバイル実装dressapp) を参照）。

| ロケール | 言語 | デフォルト音声 ID | エンジン | 備考 |
|---|---|---|---|---|
| `en` | 英語（English） | `en_US-ryan-medium` | Piper（オフライン） | `en_US-amy-low`（女性音声）にも対応 |
| `he` | ヘブライ語（`עברית`） | `he_IL-hebrew-medium` | Android システム音声 | `expo-speech` 経由で `he-il-x-heb-local` を使用して読み上げ；ヘブライ語 Piper モデルは Sherpa-ONNX に含まれていない音素化器を必要とします |
| `ar` | アラビア語（`العربية`） | `ar_JO-kareem-low` | Piper（オフライン） | ヨルダン・アラビア語（`ar_JO`） |
| `es` | スペイン語（`Español`） | `es_ES-carl-medium` | Piper（オフライン） | アーカイブ `vits-piper-es_ES-davefx-medium` をダウンロード |
| `fr` | フランス語（`Français`） | `fr_FR-siwis-medium` | Piper（オフライン） | 不自然な発音だった `fr_FR-gilles-low` から置き換え |
| `de` | ドイツ語（`Deutsch`） | `de_DE-thorsten-medium` | Piper（オフライン） | 高明瞭度の標準ドイツ語 |
| `it` | イタリア語（`Italiano`） | `it_IT-riccardo-medium` | Piper（オフライン） | アーカイブ `vits-piper-it_IT-riccardo-x_low` をダウンロード |
| `pt` | ポルトガル語（`Português`） | `pt_BR-faber-medium` | Piper（オフライン） | ブラジル・ポルトガル語 |
| `nl` | オランダ語（`Nederlands`） | `nl_NL-alex-medium` | Piper（オフライン） | アーカイブ `vits-piper-nl_NL-alex-medium` をダウンロード |
| `ru` | ロシア語（`Русский`） | `ru_RU-dmitri-medium` | Piper（オフライン） | 標準ロシア語 |
| `zh` | 中国語（`中文`） | `zh_CN-huayan-medium` | Piper（オフライン） | 標準中国語（普通話） |
| `ja` | 日本語（`日本語`） | `ja_JP-koko-medium` | Android システム音声 | 日本語向けの Sherpa-ONNX Piper アーカイブは公開されていません |
| `hi` | ヒンディー語（`हिन्दी`） | `hi_IN-rohan-medium` | Piper（オフライン） | アーカイブ `vits-piper-hi_IN-rohan-medium` をダウンロード |

### ⚖️ ライセンス境界（App Store / Play Store）
* **`OHF-Voice/piper1-gpl`（`piper-tts` / `libpiper`）** は **GPL-3.0** ライセンスの下で提供されています。別プロセス／IPC 境界で分離しない限り、`libpiper` をクローズドソースの商用モバイルバイナリへ直接リンクすると GPL-3.0 のコピーレフト義務が発生します。
* **`k2-fsa/sherpa-onnx`** は **Apache-2.0** ライセンスであり、そのコアとなる C++/ONNX Runtime Mobile ラッパーは商用アプリにも適しています。ただし、使用する音声が **`espeak-ng-data`**（`espeak-ng` は **GPL-3.0**）や GPL / CC-BY-NC ライセンスの音声チェックポイントに依存する場合は、商用配布の前に Hugging Face（`rhasspy/piper-voices`）で音素化器と各音声モデル双方のライセンスを確認してください。

---

## ⚛️ 1. React Native / Expo バインディング監査（Expo SDK 57 / RN 0.86.3）

DressApp モバイル（`apps/mobile`）は **Expo SDK `~57.0.20`** と **React Native `0.86.3`**（New Architecture 有効）上で動作しています。Sherpa-ONNX はネイティブ C++ / ONNX Runtime バイナリを同梱しているため、**Expo Go 内では動作しません**。React Native で統合する場合は、**EAS Dev Client / `npx expo prebuild`**（ネイティブバイナリの再ビルド）が必須となります。

### ラッパー比較（`v1.13.x` 対応状況）

| パッケージ | メンテナー | アーキテクチャ & プラットフォーム | 上流 `sherpa-onnx` 対応状況 | DressApp におけるステータス |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | RN New Architecture **TurboModule** + 組み込み **Expo Config Plugin**（`iOS`、`Android`） | **`v1.12.x`**（例：`1.12.35`）に固定；**`v1.13.x` への更新はまだ完了していません** | `v1.13.x` 対応後のネイティブモバイル向け**第一推奨候補**（Piper VITS モデルであれば現時点でも `v1.12.x` で利用可能） |
| **`@siteed/sherpa-onnx.rn`** | `deeeed`（`audiolab`） | Expo/RN モジュール（`iOS`、`Android`、**Web WASM**）、`@siteed/audio-studio` と連携 | npm `v1.3.1` に上流の `v1.13.0` バイナリを同梱 | **DressApp で採用済み**（`1.3.1`）；セクション 4 で説明する `patch-package` 修正が必要 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | レガシーの bare RN ブリッジ（`iOS`、`Android`） | `v1.13.x` に追従遅れ（最終更新 2026年1月；未解決の Expo アセット関連バグあり） | DressApp では **非推奨 / 推奨しません** |

### Expo SDK 57 パターン（`expo-file-system` + Sherpa-ONNX ラッパー）

音声モデルはオンデマンドで `FileSystem.documentDirectory` にダウンロードして展開します（サイズの大きい `.onnx` チェックポイントをアプリバイナリ内に直接同梱しないでください）。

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

## 🤖 2. ネイティブ Android（Kotlin）— `sherpa-onnx v1.13.8`

`k2-fsa/sherpa-onnx` の Android アーティファクトは、**JitPack** または [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) のビルド済み `.aar` アーカイブ（任意の `onnxruntime v1.28.2` 静的リンクを含む）経由で配布されています。

### Gradle セットアップ（JitPack）

`settings.gradle.kts` に以下を追加します。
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

`app/build.gradle.kts` に以下を追加します。
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### コア Kotlin ラッパー（`kotlin-api/Tts.kt`）

`v1.13.x` では、`OfflineTtsVitsModelConfig` が `OfflineTtsModelConfig` の内部にネストされ、それが `OfflineTtsConfig` に渡されます。そして `OfflineTts` は `(assetManager, config)` を受け取ります（`context.filesDir` などのファイルシステムパスからダウンロード済みモデルを読み込む場合は `assetManager = null` を指定し、APK 内蔵アセットから読み込む場合のみ `context.assets` を渡します）。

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

## 🍏 3. ネイティブ iOS（Swift）— `sherpa-onnx v1.13.8`

### 配布オプション
1. **Swift Package Manager（`Package.swift`）**: `k2-fsa/sherpa-onnx` はルートに `Package.swift` を同梱しており（`v1.13.6+` で SPM iOS ターゲットおよびサンプルの修正が含まれています）、Xcode -> *Add Package Dependencies*（`https://github.com/k2-fsa/sherpa-onnx`）から直接統合できます。
2. **XCFramework（`./build-ios.sh`）**: macOS 上でローカルにユニバーサル・スライスをビルドし、C ブリッジングヘッダーを介して `sherpa-onnx.xcframework` + `onnxruntime.xcframework` を組み込みます。*（App Store Connect 向けのアーカイブ作成時、手動で組み込んでいる場合はシミュレーター用の `x86_64` / `arm64-simulator` スライスを除去してください。）*

### コア Swift ラッパー（`SherpaOnnxOfflineTts`）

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

## 🧩 4. 出荷版モバイル実装（DressApp）

このセクションでは、`apps/mobile` が現在実際にどのように動作しているか（Android 実機でのテスト中に見つかった問題を含む）を記録します。

### コードマップ
| ファイル | 役割 |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | シングルトンサービス：Piper アーカイブのダウンロードと展開、単一の `OfflineTts` の初期化、読み上げ、停止、音声の消去を担当；ヘブライ語と日本語は Android システム音声へルーティング |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | アシスタントメッセージ上の **Play reply** / **Stop speaking** ボタン |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | 言語ごとのチップを備えた **Offline Piper TTS Test Bench**（**Me → More → Developer & Cache Tools**） |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | インストールごとに適用される `patch-package` 修正（下記参照） |

### 音声ルーティング
1. `he` または `ja` で始まる音声 ID は、`expo-speech`（`Speech.speak`）を通じて Android システムエンジンで読み上げられます。ヘブライ語では、テスト用スマートフォンで聴き比べて選定した音声 `he-il-x-heb-local` を使用します。その音声が見つからない場合は、男性（male）とラベル付けされた音声にフォールバックし、それでも見つからない場合はピッチを下げて（`0.8`）再生します。
2. その他のすべての音声 ID は `PIPER_VOICE_ARCHIVES` で参照され、`https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` から初回のみダウンロード（約 25〜64 MB）され、`documentDirectory/piper-voices/` に展開された後、単一の永続的な `OfflineTts` インスタンスを通じて再生されます。
3. ヘブライ語または日本語の音声データが端末にインストールされていない場合、アプリは **Android 設定 → システム → 言語 → テキスト読み上げの出力**（**Android Settings → System → Languages → Text-to-speech output**）を案内するエラーを表示します。

### 得られた教訓（音声を変更する前に必ずお読みください）
* **ヘブライ語に Piper を使用しない理由。** コミュニティのヘブライ語モデル（`thewh1teagle/piper-he-noa`）は、`.onnx.json` で `phoneme_type: "hebrew"` を宣言しています。これは `espeak-ng` ではなく、別のヘブライ語音素化器からの音素で学習されたものです。Sherpa-ONNX は `espeak-ng` のみを提供しているため、モデルに誤った入力が渡り、不明瞭な音声が生成されました。安全に使用できるのは `espeak` 音素タイプを持つモデルのみです。
* **アーカイブ名は実在するものである必要があります。** イタリア語とオランダ語は、公開されていないアーカイブ（`riccardo_fasol-x_low`、`nl_NL-mls-medium`）を指定していました。音声を追加する前に、必ず `tts-models` リリースのアセット一覧を確認してください。
* **`tokens.txt` には LF 改行が必要です。** 1 行目（スペースのトークン）の末尾が `\r\n` の場合、Sherpa-ONNX が誤って読み取り、数字の `3` を二重登録して `Duplicated token 3` でアプリが異常終了します。`tokens.txt` は必ず `\n` のみで書き出してください。
* **`@siteed/sherpa-onnx.rn@1.3.1` の Kotlin ラッパーが古い。** 同梱のネイティブライブラリは Sherpa-ONNX `v1.13.0` であり、`OfflineTtsModelConfig` 上に `OfflineTtsZipVoiceModelConfig` と `OfflineTtsSupertonicModelConfig` を期待しますが、ラッパーの `Tts.kt` にこれらが欠落していたため、初回の合成呼び出し時に `ClassNotFoundException` でクラッシュしていました。このパッチで両クラスを追加しており、`patch-package`（`apps/mobile/package.json` の `postinstall`）によって自動的に適用されます。
* **NDK バージョン。** Android ビルドでは `apps/mobile/android/build.gradle` で `ndkVersion = "27.0.12077973"` を使用しています。NDK `27.1.12297006` には `libc.so` が含まれておらず、`react-native-worklets` の CMake ステップが失敗していました。
* **Expo Go は使用不可。** アプリにはネイティブの Dev Client ビルドが必要です。
* **Clear Voices はダウンロード済みのすべての音声を削除します**（テスト中に手動でコピーした音声も含まれます）。

### テストチェックリスト
1. Android スマートフォンにデバッグビルドをインストールし、**Me → More → Developer & Cache Tools** を開きます。
2. 各言語のチップを選択し、**Test Offline Piper TTS** をタップします。Piper 対応言語は初回使用時にダウンロードされるため、Wi-Fi を使用してください。
3. ヘブライ語と日本語については、Google 音声サービスの音声データがインストールされていることを確認します。
4. **Stylist** で、各言語のアシスタントメッセージにある **Play reply** をタップします。

---

## ⚠️ 本番環境向けエンジニアリング必須チェックリスト

* **メモリ管理とシングルトン**: 音声読み上げ呼び出しのたびに `OfflineTts` をインスタンス化しないでください。`.onnx` グラフを繰り返し RAM にロードすると、Android の OOM キルや iOS の Jetsam による強制終了を引き起こします。`OfflineTts` は必ず単一の永続的なシングルトン（Singleton）インスタンスでラップしてください。
* **ストリーミングと低遅延再生**: 標準の VITS 合成は文全体の PCM 配列を出力します。`libpiper` を使用する環境では、文境界でのチャンキングと **Piper `v1.8.0` 分割モデル**（`encoder.onnx` + `decoder.onnx`）を組み合わせることで、最初の音声出力までの遅延を約 0.2 秒まで短縮できます。
* **AV Foundation バインディング（iOS）**: 生成された `[Float]` PCM サンプルと `sampleRate` を `AVAudioPCMBuffer` にマッピングし、`AVAudioEngine` / `AVAudioPlayerNode` 上にスケジュールしてギャップレス再生を実現します。
* **バックグラウンドでのアセットダウンロード**: アプリが OS によりサスペンドされた際に数 MB のダウンロードが中断されないよう、バックグラウンドダウンロード API（`expo-file-system` のバックグラウンドタスクまたは `react-native-background-downloader`）を使用して、CDN または Hugging Face（`rhasspy/piper-voices`）から音声アーカイブ（`.onnx`、`.onnx.json`、`tokens.txt`、`espeak-ng-data`）をオンデマンドで取得してください。
* **音声ファイル:** `tokens.txt` は `\n` 改行を使用する必要があり、アプリに追加するアーカイブ URL は事前に `tts-models` リリースに存在することを確認してください。
* **ハードウェアアクセラレーション（`v1.13.8`）**: `sherpa-onnx v1.13.8` は拡張された NPU／デリゲートサポート（Android の Qualcomm QNN や Apple Silicon の CoreML オプションを含む）を備えた `onnxruntime v1.28.2` を同梱していますが、VITS の音素化グラフにおいては `"cpu"` が引き続き最も予測可能性の高いベースラインとなります。
