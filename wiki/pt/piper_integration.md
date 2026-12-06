# Guia de Integração Mobile do Piper TTS (Piper v1.8.0 e Sherpa-ONNX v1.13.8)

Este guia documenta como integrar o **Piper TTS (`v1.8.0`)** via **`OHF-Voice/piper1-gpl`** e **`Sherpa-ONNX` (`v1.13.8`)** como uma solução de conversão de texto em fala (TTS) 100% offline e executada localmente no dispositivo para React Native (Expo SDK 57), Android Nativo (Kotlin) e iOS Nativo (Swift).

> **Linha de Base de Versões (Dezembro de 2026)**
> - **Motor Piper TTS:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), lançado em 4 de setembro de 2026; PyPI `piper-tts==1.8.0`).
> - **Runtime Mobile Sherpa-ONNX:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), incluindo **`onnxruntime v1.28.2`**. *(Nota: o `sherpa-onnx v2.0.x` também foi introduzido entre outubro e novembro de 2026, enquanto os bindings do ecossistema mobile têm como alvo as versões `v1.12.x`–`v1.13.x`.)*
>
> **DressApp conforme publicado (dezembro de 2026):** O `apps/mobile` usa **`@siteed/sherpa-onnx.rn@1.3.1`**, que empacota o runtime nativo do Sherpa-ONNX **`v1.13.0`**, baixa pacotes de voz do Piper a partir da release `tts-models` de `k2-fsa/sherpa-onnx` e fala **hebraico e japonês com a voz do sistema Android** (`expo-speech`). Veja [4. Implementação Mobile Publicada](#-4-implementação-mobile-publicada-dressapp).

---

## 🏛️ Novidades do Piper `v1.8.0` e Arquitetura

### Principais Melhorias da `v1.8.0`
1. **Streaming de Baixa Latência para Modelos Divididos (`libpiper`)**:
   - Os modelos podem ser divididos em codificador (encoder) e decodificador (decoder) usando:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     Isso gera os arquivos `model.encoder.onnx` e `model.decoder.onnx` (incluindo suporte a decodificador `fp16` com conversão automática de latentes em `float16`).
   - Quando colocados juntos, o `libpiper` (`piper_create`) os detecta automaticamente e executa decodificação em blocos sobrepostos adaptada à taxa de transferência medida do decodificador, reduzindo o **tempo até o primeiro áudio para ~0,2 s** em vez de aguardar a síntese da frase inteira.
2. **Melhorias no Fonemizador e Validação Estrita**:
   - Adicionados o **`HebrewPhonemizer`** (tratamento de diacríticos/niqqud baseado no Nakdimon) em `piper.train.infer_torch` e um **fonemizador nativo para tailandês (`TLTK`)**, além de uma versão atualizada do `espeak-ng` empacotada.
   - Tipos de fonemas não suportados agora lançam um `ValueError` explícito em vez de recorrer silenciosamente a uma saída corrompida do `espeak-ng`.
3. **Inferência Multi-Thread ~3× Mais Rápida (`libpiper`)**:
   - Corrigidos os gargalos de thread única do `onnxruntime` no `libpiper`. A inferência agora escala automaticamente as threads intra-op para os núcleos de desempenho no Apple Silicon e para metade das threads de hardware disponíveis em outras plataformas (limitado a 4).
4. **Correções em C++ e Plataformas**:
   - CLI em C++ do `libpiper` portada, adicionados IDs de locutor padrão para vozes multi-locutor, corrigidas falhas de cabeçalho WAV em textos vazios e aprimorado o empacotamento de DLLs para Windows MSVC/MSYS2.

### Recursos Complementares de Voz
A síntese de fala no dispositivo via Piper + Sherpa-ONNX requer os seguintes recursos por voz (hospedados remotamente e baixados sob demanda):
1. **Arquivo de modelo (`*.onnx` ou dividido `*.encoder.onnx` + `*.decoder.onnx`)**: Pesos compilados da rede neural VITS.
2. **Arquivo de configuração (`*.onnx.json`)**: Metadados da voz, regras de fonemas e IDs de locutor.
3. **Arquivo de tokens (`tokens.txt`)**: Mapeia fonemas/caracteres para IDs inteiros correspondentes às camadas do dicionário de saída do modelo.
4. **Arquivo de léxico (`lexicon.txt`, opcional dependendo do modelo)**: Substituições de palavras para fonemas separadas por espaço.
5. **Diretório de dados do fonemizador (`espeak-ng-data`)**: Recursos compilados de idioma/fonemas do `espeak-ng` (ou regras do Nakdimon para hebraico).

#### Formatos de Exemplo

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

### Matriz de Vozes Padrão para 13 Idiomas (DressApp)

O DressApp mapeia automaticamente o idioma da interface do usuário para sua voz padrão no momento do cadastro e na troca de idioma. Onze idiomas usam vozes Piper offline; hebraico e japonês usam a voz do sistema Android (veja [4. Implementação Mobile Publicada](#-4-implementação-mobile-publicada-dressapp)):

| Localidade | Idioma | ID de Voz Padrão | Motor | Observações |
|---|---|---|---|---|
| `en` | Inglês | `en_US-ryan-medium` | Piper (offline) | Também oferece suporte a `en_US-amy-low` (Feminina) |
| `he` | Hebraico (`עברית`) | `he_IL-hebrew-medium` | Voz do sistema Android | Falado com `he-il-x-heb-local` via `expo-speech`; o modelo Piper de hebraico precisa de um fonemizador que o Sherpa-ONNX não inclui |
| `ar` | Árabe (`العربية`) | `ar_JO-kareem-low` | Piper (offline) | Árabe jordaniano (`ar_JO`) |
| `es` | Espanhol (`Español`) | `es_ES-carl-medium` | Piper (offline) | Baixa o pacote `vits-piper-es_ES-davefx-medium` |
| `fr` | Francês (`Français`) | `fr_FR-siwis-medium` | Piper (offline) | Substituiu `fr_FR-gilles-low`, que soava estranho |
| `de` | Alemão (`Deutsch`) | `de_DE-thorsten-medium` | Piper (offline) | Alemão padrão de alta clareza |
| `it` | Italiano (`Italiano`) | `it_IT-riccardo-medium` | Piper (offline) | Baixa o pacote `vits-piper-it_IT-riccardo-x_low` |
| `pt` | Português (`Português`) | `pt_BR-faber-medium` | Piper (offline) | Português brasileiro |
| `nl` | Holandês (`Nederlands`) | `nl_NL-alex-medium` | Piper (offline) | Baixa o pacote `vits-piper-nl_NL-alex-medium` |
| `ru` | Russo (`Русский`) | `ru_RU-dmitri-medium` | Piper (offline) | Russo padrão |
| `zh` | Chinês (`中文`) | `zh_CN-huayan-medium` | Piper (offline) | Chinês mandarim |
| `ja` | Japonês (`日本語`) | `ja_JP-koko-medium` | Voz do sistema Android | Nenhum pacote Piper do Sherpa-ONNX foi publicado para japonês |
| `hi` | Hindi (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (offline) | Baixa o pacote `vits-piper-hi_IN-rohan-medium` |

### ⚖️ Limites de Licenciamento (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** é licenciado sob **GPL-3.0**. Vincular o `libpiper` diretamente em um binário mobile comercial de código fechado aciona obrigações copyleft da GPL-3.0, a menos que seja isolado por meio de fronteiras de processo separado/IPC.
* **`k2-fsa/sherpa-onnx`** é licenciado sob **Apache-2.0**, tornando seu wrapper principal em C++/ONNX Runtime Mobile compatível com aplicativos comerciais. No entanto, se a sua voz depender de **`espeak-ng-data`** (`espeak-ng` é **GPL-3.0**) ou de checkpoints de voz GPL/CC-BY-NC, verifique tanto as licenças do fonemizador quanto as de cada modelo de voz no Hugging Face (`rhasspy/piper-voices`) antes da distribuição comercial.

---

## ⚛️ 1. Auditoria de Bindings para React Native / Expo (Expo SDK 57 / RN 0.86.3)

O DressApp Mobile (`apps/mobile`) executa o **Expo SDK `~57.0.20`** com **React Native `0.86.3`** (Nova Arquitetura habilitada). Como o Sherpa-ONNX empacota binários nativos em C++ / ONNX Runtime, **ele não pode ser executado no Expo Go** — qualquer integração com React Native requer **EAS Dev Client / `npx expo prebuild`** (recompilação do binário nativo).

### Comparação de Wrappers (Alinhamento `v1.13.x`)

| Pacote | Mantenedor | Arquitetura e Plataformas | Alinhamento com `sherpa-onnx` Upstream | Status para o DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | Nova Arquitetura RN **TurboModule** + **plugin de config Expo** integrado (`iOS`, `Android`) | Fixado na **`v1.12.x`** (ex.: `1.12.35`); **ainda não atualizado para `v1.13.x`** | **Candidato principal recomendado** para mobile nativo assim que a `v1.13.x` chegar (ou utilizável hoje na `v1.12.x` para modelos VITS do Piper) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Módulo Expo/RN (`iOS`, `Android`, **Web WASM**), em conjunto com `@siteed/audio-studio` | O npm `v1.3.1` empacota os binários upstream `v1.13.0` | **Adotado pelo DressApp** (`1.3.1`); precisa da correção via `patch-package` descrita na seção 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Bridge legado de RN puro (`iOS`, `Android`) | Atrasado em relação à `v1.13.x` (última atividade em jan/2026; bugs abertos de assets no Expo) | **Descontinuado / Não Recomendado** para o DressApp |

### Padrão Expo SDK 57 (`expo-file-system` + Wrapper Sherpa-ONNX)

Baixe e extraia os modelos de voz sob demanda para `FileSystem.documentDirectory` (nunca empacote checkpoints `.onnx` grandes dentro do binário):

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

## 🤖 2. Android Nativo (Kotlin) — `sherpa-onnx v1.13.8`

Os artefatos Android de `k2-fsa/sherpa-onnx` são distribuídos via **JitPack** ou arquivos `.aar` pré-compilados em [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (com vinculação estática opcional do `onnxruntime v1.28.2`).

### Configuração do Gradle (JitPack)

Em `settings.gradle.kts`:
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

Em `app/build.gradle.kts`:
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### Wrapper Principal em Kotlin (`kotlin-api/Tts.kt`)

Na `v1.13.x`, `OfflineTtsVitsModelConfig` é aninhado dentro de `OfflineTtsModelConfig`, que é passado para `OfflineTtsConfig`, e `OfflineTts` recebe `(assetManager, config)` (`assetManager = null` ao carregar modelos baixados de caminhos no sistema de arquivos como `context.filesDir`, ou `context.assets` ao carregar dos assets do APK):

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

## 🍏 3. iOS Nativo (Swift) — `sherpa-onnx v1.13.8`

### Opções de Distribuição
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` fornece um `Package.swift` na raiz (com correções para o target/exemplo iOS no SPM incluídas a partir da `v1.13.6+`), permitindo integração direta via Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: Compile slices universais localmente no macOS e incorpore `sherpa-onnx.xcframework` + `onnxruntime.xcframework` com um bridging header em C. *(Para arquivamento no App Store Connect, remova os slices de simulador `x86_64` / `arm64-simulator` se estiver incorporando manualmente.)*

### Wrapper Principal em Swift (`SherpaOnnxOfflineTts`)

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

## 🧩 4. Implementação Mobile Publicada (DressApp)

Esta seção registra o que o `apps/mobile` realmente faz hoje, incluindo os problemas encontrados durante os testes em um celular Android físico.

### Mapa de Código
| Arquivo | Papel |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Serviço Singleton: baixa e extrai pacotes do Piper, inicializa uma instância de `OfflineTts`, fala, interrompe e limpa vozes; roteia hebraico e japonês para a voz do sistema Android |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | Botão **Reproduzir resposta** / **Parar fala** nas mensagens do assistente |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Bancada de Testes do Piper TTS Offline** com um chip por idioma (**Eu → Mais → Ferramentas de Desenvolvedor e Cache**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | Correção `patch-package` aplicada em toda instalação (veja abaixo) |

### Roteamento de Vozes
1. IDs de voz que começam com `he` ou `ja` são falados pelo motor do sistema Android por meio do `expo-speech` (`Speech.speak`). O hebraico usa a voz `he-il-x-heb-local`, escolhida de ouvido em um celular de teste. Se essa voz estiver ausente, o app recorre a uma voz marcada como masculina e, depois, a um tom mais grave (`0.8`).
2. Qualquer outro ID de voz é buscado em `PIPER_VOICE_ARCHIVES`, baixado uma única vez de `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (cerca de 25–64 MB), extraído em `documentDirectory/piper-voices/` e reproduzido por uma única instância persistente de `OfflineTts`.
3. Se os dados de voz em hebraico ou japonês não estiverem instalados no celular, o app exibe um erro que aponta para **Configurações do Android → Sistema → Idiomas → Saída de texto para voz**.

### Lições Aprendidas (Leia Antes de Alterar Vozes)
* **Por que o hebraico não usa Piper.** O modelo comunitário de hebraico (`thewh1teagle/piper-he-noa`) declara `phoneme_type: "hebrew"` no seu `.onnx.json`: ele foi treinado com fonemas de um fonemizador de hebraico separado, não do `espeak-ng`. O Sherpa-ONNX oferece apenas `espeak-ng`, então o modelo recebia a entrada errada e produzia uma fala pouco clara. Apenas modelos com tipo de fonema `espeak` são seguros para uso.
* **Os nomes dos pacotes devem existir.** Italiano e holandês apontavam para pacotes que nunca foram publicados (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Sempre confira a lista de assets da release `tts-models` antes de adicionar uma voz.
* **`tokens.txt` precisa de quebras de linha LF.** O Sherpa-ONNX lê a primeira linha (o token de espaço) incorretamente quando ela termina em `\r\n`, registra o dígito `3` duas vezes e encerra o app com `Duplicated token 3`. Escreva `tokens.txt` apenas com `\n`.
* **O wrapper Kotlin de `@siteed/sherpa-onnx.rn@1.3.1` está desatualizado.** Sua biblioteca nativa é o Sherpa-ONNX `v1.13.0`, que espera `OfflineTtsZipVoiceModelConfig` e `OfflineTtsSupertonicModelConfig` em `OfflineTtsModelConfig`; o `Tts.kt` do wrapper não tinha ambos, então a primeira chamada de síntese falhava com `ClassNotFoundException`. O patch adiciona as duas classes e é aplicado automaticamente pelo `patch-package` (`postinstall` em `apps/mobile/package.json`).
* **Versão do NDK.** O build do Android usa `ndkVersion = "27.0.12077973"` em `apps/mobile/android/build.gradle`. O NDK `27.1.12297006` não tinha `libc.so`, o que quebrava a etapa do CMake de `react-native-worklets`.
* **Sem Expo Go.** O app precisa de um build nativo de Dev Client.
* **Limpar Vozes exclui todas as vozes baixadas**, incluindo qualquer voz copiada manualmente durante os testes.

### Checklist de Testes
1. Instale o build de depuração em um celular Android e abra **Eu → Mais → Ferramentas de Desenvolvedor e Cache**.
2. Escolha cada chip de idioma e toque em **Testar Piper TTS Offline**. Os idiomas do Piper são baixados no primeiro uso, portanto use Wi-Fi.
3. Para hebraico e japonês, confirme se os dados de voz dos Serviços de Fala do Google estão instalados.
4. No **Stylist**, toque em **Reproduzir resposta** em uma mensagem do assistente em cada idioma.

---

## ⚠️ Checklist Essencial de Engenharia para Produção

* **Gerenciamento de Memória e Singletons**: Nunca instancie `OfflineTts` a cada chamada de fala. Carregar grafos `.onnx` repetidamente na RAM dispara encerramentos por OOM no Android ou Jetsam no iOS. Sempre envolva `OfflineTts` em uma única instância Singleton persistente.
* **Streaming e Reprodução de Baixa Latência**: A síntese VITS padrão gera arrays PCM de frases completas; combine a segmentação nos limites de frase com **modelos divididos do Piper `v1.8.0`** (`encoder.onnx` + `decoder.onnx`) onde o `libpiper` for utilizado, reduzindo a latência do primeiro áudio para ~0,2 s.
* **Binding do AV Foundation (iOS)**: Mapeie os samples PCM `[Float]` e o `sampleRate` gerados para um `AVAudioPCMBuffer` agendado em um `AVAudioEngine` / `AVAudioPlayerNode` para reprodução contínua sem cortes.
* **Downloads de Recursos em Segundo Plano**: Baixe os pacotes de voz (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) sob demanda de uma CDN ou do Hugging Face (`rhasspy/piper-voices`) usando APIs de download em segundo plano (tarefas em segundo plano do `expo-file-system` ou `react-native-background-downloader`) para que a suspensão do app pelo sistema operacional não interrompa downloads de vários megabytes.
* **Arquivos de Voz:** `tokens.txt` deve usar quebras de linha `\n`, e qualquer URL de pacote deve existir na release `tts-models` antes de ser adicionada ao aplicativo.
* **Aceleração de Hardware (`v1.13.8`)**: O `sherpa-onnx v1.13.8` inclui o `onnxruntime v1.28.2` com suporte ampliado a NPUs/delegates (incluindo Qualcomm QNN no Android e opções de CoreML no Apple Silicon), embora `"cpu"` continue sendo a linha de base mais previsível para grafos VITS fonemizados.
