# Arquitetura de Áudio e Fala do DressApp: Análise Profunda de STT e TTS

Este documento apresenta um detalhamento técnico completo, análise arquitetural e guia do usuário para os subsistemas de Speech-to-Text (STT) e Text-to-Speech (TTS) dentro do ecossistema DressApp. Ele aborda tanto os pipelines multimodais de IA no lado do servidor quanto os fallbacks locais de fala nos clientes web e mobile.

---

## 1. Resumo Executivo e Proposta de Valor

### Visão Geral de Alto Nível
O DressApp integra um sistema de áudio de camada dupla altamente resiliente, projetado para oferecer um ciclo de conversação imersivo e sem usar as mãos com o Stylist Virtual de IA. O sistema oferece suporte completo a fala bidirecional:
* **Speech-to-Text (STT)**: Transcreve comandos de voz do usuário para orientar consultas ao guarda-roupa, criação de looks e conselhos de estilo. Ele roteia automaticamente entre um container sidecar Gemma4 local (on-premises) e o endpoint multimodal nativo Gemini 3.5 Flash-Lite do Google.
* **Text-to-Speech (TTS)**: Sintetiza as orientações de look do Stylist Virtual em áudio falado de alta qualidade. Utiliza os recursos nativos de geração de áudio do Gemini no servidor, com fallback automático para síntese Web Speech no cliente e motores Piper TTS offline no dispositivo para módulos mobile.

### Fluxo Arquitetural

```mermaid
graph TD
    User([Usuário]) -->|Entrada de Voz| FE[Frontend React]
    
    subgraph Cliente (Navegador / Dispositivo Móvel)
        FE -->|1. Web Speech API STT| LocalSTT[Reconhecimento de Fala Local]
        FE -->|2. Gravação via Microfone| WebM[Blob de Áudio: audio/webm]
        LocalSTT -->|Transcrição de Texto| TextQuery[Campo de Entrada de Texto]
    end

    WebM -->|POST /api/v1/stylist| API[Gateway FastAPI]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph Serviços de Backend
        API --> STT[Serviço STT: EyesSTTService]
        STT -->|Verificar Substituição| Provider{Provedor?}
        Provider -->|Gemma| Gemma[Container Sidecar Gemma4]
        Provider -->|Gemini| GeminiSTT[Gemini 3.5 Flash-Lite Multimodal]
        Gemma -->|Fallback| GeminiSTT
        
        API --> Brain[Serviço Stylist Brain]
        Brain -->|Resposta em Texto| TTS[Serviço TTS: GeminiTTSService]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS[Gemini Flash TTS]
    end

    GeminiTTS -->|Bytes de Áudio Brutos| TTS
    TTS -->|Codificado em Base64| API
    API -->|Resposta JSON: tts_audio_base64| FE
    
    FE -->|Decodificar e Reproduzir| Playback[Reprodutor HTML Audio / Waveform]
    FE -->|Fallback se Sem Áudio do Servidor| LocalTTS[Web Speech API: speechSynthesis]
```

### Proposta de Valor para o Usuário
* **Interação Sem Atrito**: Os usuários podem descrever dúvidas de estilo, consultar peças do guarda-roupa e pedir combinações de looks totalmente sem usar as mãos.
* **Baixa Latência e Alta Agilidade**: O reconhecimento de fala em tempo real no lado do cliente fornece feedback visual instantâneo da transcrição enquanto o usuário fala.
* **Robustez à Prova de Falhas**: Se o modelo dedicado Gemma4 falhar, o sistema alterna automaticamente para o Gemini 3.5 Flash-Lite. Se a geração de fala no servidor falhar, o navegador sintetiza o texto localmente na hora usando a Web Speech API.
* **Privacidade e Recursos Offline**: O padrão de integração Piper/Sherpa-ONNX garante que os aplicativos clientes mobile possam executar a geração de fala inteiramente no dispositivo, economizando largura de banda do servidor e protegendo a privacidade do usuário.

---

## 2. Manual Completo do Usuário

### Topologia da Interface Visual (Painel de Chat do Stylist)

```text
+---------------------------------------------------------+
| [<-] AI Stylist                    [Lista de Sessões][] |
+---------------------------------------------------------+
|                                                         |
|  (IA) Aqui está uma recomendação de look elegante...    |
|      [================ Reprodutor Waveform ==========]  |
|                                                         |
|  (Usuário) "Que sapatos combinam com esses tênis?"      |
|                                                         |
|  (IA) Sugiro combiná-los com calça chino bege.          |
|      +-------------------------------------------+      |
|      | [Ícone Volume] Reproduzir (השמע תשובה)    |      |
|      +-------------------------------------------+      |
|                                                         |
+---------------------------------------------------------+
| [📷] [🎤 Segure/Toque] [ Digite sua mensagem...    ] [>]|
+---------------------------------------------------------+
```

### Guias Passo a Passo de Modos e Fluxos

#### 1. Modo de Consulta por Voz (Entrada Speech-to-Text)
* **Iniciar Gravação**: O usuário toca no botão do microfone (`[🎤]`) na barra de entrada do stylist.
* **STT do Navegador (Primário)**: Em navegadores compatíveis (ex.: Chrome, Safari), o sistema solicita permissões de microfone e aciona `window.SpeechRecognition`. Transcrições parciais aparecem na barra de entrada em tempo real.
* **Gravação/Fallback (Alternativo)**: Em navegadores sem APIs de reconhecimento de fala (ex.: Firefox Desktop), a interface grava trechos de áudio WebM brutos via `MediaRecorder` por padrão.
* **Envio**: Assim que a fala termina, a consulta em texto é preenchida e enviada automaticamente. Se a gravação de fallback foi utilizada, o binário de áudio é empacotado em um `MultipartForm` sob o campo `voice_audio` e analisado no backend.

#### 2. Modo de Resposta Falada (Saída Text-to-Speech)
* **Reprodução Automática**: Depois que o AI Stylist processa uma solicitação, a resposta é reproduzida automaticamente caso o áudio do servidor seja gerado.
* **Repetição Manual**: Cada cartão de mensagem da IA contém um botão dinâmico com o rótulo **Reproduzir resposta** (ou variantes localizadas como **השמע תשובה**). Na web, clicar nele transmite o áudio sintetizado novamente; no aplicativo mobile, ele fala a resposta no dispositivo (voz Piper offline, ou a voz do sistema Android para hebraico e japonês).
* **Alternar Parada**: Clicar no botão enquanto o áudio estiver tocando interrompe imediatamente o fluxo de áudio.

### Tratamento de Erros e Feedback ao Usuário
* **Permissões de Microfone Negadas**: O frontend captura erros de permissão e exibe uma notificação toast instruindo o usuário a habilitar o acesso ao microfone nas configurações do navegador.
* **Fallbacks para Navegadores Sem Suporte**: Se o navegador não possuir reconhecimento nativo, a interface recorre com segurança à entrada de texto padrão.
* **Silêncio na Síntese de Voz**: Se a síntese de fala falhar, um rastreamento no console registra a falha e a interface redefine o botão de fala para o estado ocioso para evitar travamentos do botão.

---

## 3. Stack Tecnológica e Análise Profunda de Capacidades

### Orquestração Principal e IA/Lógica

#### Speech-to-Text de Camada Dupla (`stt_service.py`)
O orquestrador de backend usa `EyesSTTService` para implementar um sistema de transcrição robusto e tolerante a falhas com caminho duplo:
1. **Caminho de Container Dedicado (Gemma4)**: Quando `EYES_PROVIDER=gemma` está ativo, o serviço envia uma requisição `POST` com o arquivo de áudio para o espaço do container Gemma4 (`EYES_GEMMA_SPACE_URL`).
2. **Caminho Multimodal Nativo (Gemini 3.5 Flash-Lite)**: Se o container Gemma falhar ou for ignorado, `GeminiSTTService` assume o controle. Os bytes de áudio são convertidos em um objeto multimodal inline e processados diretamente pelo Gemini:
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

#### TTS Multimodal no Lado do Servidor (`tts_service.py`)
Em vez de depender de APIs de áudio em nuvem de terceiros, o DressApp utiliza a síntese de fala nativa do **Gemini Flash TTS** (`gemini-3.8-flash-tts`):
* **Configuração do Modelo de Áudio**: A requisição solicita explicitamente ao Gemini que responda em formato de áudio:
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
* **Extração do Payload**: O backend extrai os bytes de áudio retornados das partes `inline_data.data` do candidato, codifica-os em base64 e os envia ao frontend.

---

### Pipelines de Dados e Contexto

#### Pipeline da API de Backend (`logic.py`)
Quando uma consulta ao stylist chega ao backend:
1. `logic.py` verifica se `voice_audio` foi fornecido. Em caso afirmativo, invoca `stt_service.transcribe` para converter o áudio em uma transcrição textual.
2. A transcrição é processada pelo Stylist Brain para gerar uma recomendação contextualizada.
3. O texto gerado é enviado para `tts_service.speak_to_bytes` usando a voz preferida do usuário.
4. Os bytes de saída são convertidos em base64 e retornados em `tts_audio_base64`.
5. Cada estágio registra sua latência (`whisper_ms`, `stylist_brain_ms`, `tts_ms`) para monitorar o desempenho.

---

### Arquitetura de Frontend e Cliente

#### Wrapper da Web Speech API (`speech.js`)
* **Mapeamento BCP-47**: O frontend mapeia códigos de idioma locais de 2 letras para seus correspondentes BCP-47 completos (ex.: `he` -> `he-IL`, `ar` -> `ar-SA`) para buscar as vozes regionais corretas de síntese de fala.
* **Garantia de Vozes Carregadas**: Chrome e Safari carregam vozes nativas do sistema de forma assíncrona. O frontend prepara as vozes usando um listener encapsulado em Promise no evento `voiceschanged`:
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **Hierarquia de Correspondência de Voz**: Se a voz regional exata estiver ausente, ela recorre ao prefixo do idioma principal ou ao código base do idioma antes de usar o inglês padrão.

#### Fallback Local de TTS
Se o backend não retornar `tts_audio_base64` (ou se ele for nulo), o frontend utiliza o motor nativo de conversão de texto em fala do navegador do cliente:
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### Blueprint de TTS Offline Piper no Dispositivo (Módulos de Cliente Mobile)
Para plataformas mobile (Expo / React Native, Android Nativo e iOS Nativo) em que os servidores devem ser evitados para operações offline:
* **Linha de Base do Motor e Runtime**: Tem como alvo **Piper TTS `v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)) e **Sherpa-ONNX `v1.13.8`** (`k2-fsa/sherpa-onnx`, incluindo `onnxruntime v1.28.2`).
* **Capacidades do Piper `v1.8.0`**: Oferece suporte a streaming de modelos divididos (`model.encoder.onnx` + `model.decoder.onnx` com ~0,2 s até o primeiro áudio no `libpiper`), `HebrewPhonemizer` (diacríticos/niqqud baseados no Nakdimon), tailandês nativo (`TLTK`), validação estrita de fonemas com `ValueError` e execução multi-thread no `onnxruntime` ~3× mais rápida.
* **Bindings Mobile do Sherpa-ONNX `v1.13.8`**:
  * **React Native / Expo (SDK 57, RN 0.86.3)**: Requer **EAS Dev Client / `npx expo prebuild`** (não funciona no Expo Go). Candidato TurboModule principal `react-native-sherpa-onnx` (`XDcobra`, inclui plugin de configuração Expo, atualmente fixado na `v1.12.x`), ou `@siteed/sherpa-onnx.rn` multiplataforma (`v1.3.1`, iOS/Android/Web WASM).
  * **Android Nativo (Kotlin)**: JitPack `com.github.k2-fsa:sherpa-onnx:v1.13.8` usando `OfflineTtsVitsModelConfig` dentro de `OfflineTtsModelConfig` -> `OfflineTtsConfig`.
  * **iOS Nativo (Swift)**: Swift Package Manager (`Package.swift`, correções de SPM para iOS na `v1.13.6+`) ou `.xcframework` (`./build-ios.sh`) usando `SherpaOnnxOfflineTtsConfig`.
* **Arquitetura de Componentes**:
  1. **Modelo e Configuração (`*.onnx` ou dividido `*.encoder.onnx` + `*.decoder.onnx`, `*.onnx.json`)**: Pesos de voz pré-treinados baixados sob demanda.
  2. **Tokens (`tokens.txt`)**: Mapeia fonemas para camadas específicas de saída do modelo.
  3. **Léxico (`lexicon.txt`, opcional)**: Mapeia palavras diretamente para sons fonéticos.
  4. **Fonemizador (`espeak-ng-data`)**: Recursos compilados que executam a tradução de fonemas específica de cada idioma no dispositivo.
* **Mapeamento Padrão para 13 Idiomas**: O aplicativo define automaticamente `preferred_voice_id` durante o cadastro ou nas trocas de idioma, eliminando configurações manuais em listas suspensas. Onze idiomas usam vozes Piper offline; hebraico e japonês usam a voz do sistema Android (`expo-speech`):
  * **Inglês (`en`)**: `en_US-ryan-medium` (Piper)
  * **Hebraico (`he`)**: `he_IL-hebrew-medium` (voz do sistema Android `he-il-x-heb-local`; o modelo Piper de hebraico precisa de um fonemizador que o Sherpa-ONNX não inclui)
  * **Árabe (`ar`)**: `ar_JO-kareem-low` (Piper)
  * **Espanhol (`es`)**: `es_ES-carl-medium` (Piper)
  * **Francês (`fr`)**: `fr_FR-siwis-medium` (Piper)
  * **Alemão (`de`)**: `de_DE-thorsten-medium` (Piper)
  * **Italiano (`it`)**: `it_IT-riccardo-medium` (Piper)
  * **Português (`pt`)**: `pt_BR-faber-medium` (Piper)
  * **Holandês (`nl`)**: `nl_NL-alex-medium` (Piper)
  * **Russo (`ru`)**: `ru_RU-dmitri-medium` (Piper)
  * **Chinês (`zh`)**: `zh_CN-huayan-medium` (Piper)
  * **Japonês (`ja`)**: `ja_JP-koko-medium` (voz do sistema Android; nenhum pacote Piper foi publicado)
  * **Hindi (`hi`)**: `hi_IN-rohan-medium` (Piper)
* **Conforme Publicado em `apps/mobile`**: O aplicativo usa `@siteed/sherpa-onnx.rn@1.3.1` (runtime Sherpa-ONNX `v1.13.0`) com uma correção via `patch-package` para seu `Tts.kt` em Kotlin. Os pacotes de voz são baixados uma única vez da release `tts-models` de `k2-fsa/sherpa-onnx`. Veja `piper_integration.md`, seção 4, para o mapa de código, as lições aprendidas e o checklist de testes.
