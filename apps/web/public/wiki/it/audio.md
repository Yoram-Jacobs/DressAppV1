# Architettura audio e vocale di DressApp: analisi approfondita di STT e TTS

Questo documento fornisce un'analisi tecnica completa, uno studio architetturale e una guida utente per i sottosistemi Speech-to-Text (STT) e Text-to-Speech (TTS) all'interno dell'ecosistema DressApp. Descrive nel dettaglio sia le pipeline di IA multimodale lato server sia i meccanismi locali di fallback vocale per client web e mobile.

---

## 1. Riepilogo esecutivo e proposta di valore

### Panoramica ad alto livello
DressApp integra un sistema audio a doppio livello ad alta resilienza progettato per offrire un ciclo di conversazione immersivo e a mani libere con lo Stilista Virtuale IA. Il sistema supporta la comunicazione vocale bidirezionale completa:
* **Speech-to-Text (STT)**: Trascrive i comandi vocali dell'utente per guidare le ricerche nel guardaroba, la creazione di outfit e i consigli di stile. Instrada automaticamente le richieste tra un container sidecar Gemma4 on-premise e l'endpoint multimodale nativo Gemini 3.5 Flash-Lite di Google.
* **Text-to-Speech (TTS)**: Sintetizza i consigli di stile dello Stilista Virtuale in audio parlato di alta qualità. Sfrutta le capacità native di generazione audio di Gemini a livello server, con fallback automatico alla sintesi Web Speech lato client e motori Piper TTS offline su dispositivo per i pod mobile.

### Flusso architetturale

```mermaid
graph TD
    User([Utente]) -->|Input vocale| FE[Frontend React]
    
    subgraph Lato client - Browser e mobile
        FE -->|1. Web Speech API STT| LocalSTT[Riconoscimento vocale locale]
        FE -->|2. Registrazione microfono| WebM[Blob audio: audio/webm]
        LocalSTT -->|Trascrizione testo| TextQuery[Campo di input testo]
    end

    WebM -->|POST /api/v1/stylist| API[Gateway FastAPI]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph Servizi backend
        API --> STT[Servizio STT: EyesSTTService]
        STT -->|Verifica override| Provider{Provider}
        Provider -->|Gemma| Gemma[Container sidecar Gemma4]
        Provider -->|Gemini| GeminiSTT[Gemini 3.5 Flash-Lite multimodale]
        Gemma -->|Fallback| GeminiSTT
        
        API --> Brain[Servizio Stylist Brain]
        Brain -->|Risposta testuale| TTS[Servizio TTS: GeminiTTSService]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS[Gemini Flash TTS]
    end

    GeminiTTS -->|Byte audio grezzi| TTS
    TTS -->|Codificato in Base64| API
    API -->|Risposta JSON: tts_audio_base64| FE
    
    FE -->|Decodifica e riproduci| Playback[Audio HTML / Lettore forma d'onda]
    FE -->|Fallback senza audio server| LocalTTS[Web Speech API: speechSynthesis]
```

### Proposta di valore per l'utente
* **Interazione senza attriti**: Gli utenti possono descrivere dubbi di stile, consultare i capi del guardaroba e richiedere abbinamenti di outfit interamente a mani libere.
* **Bassa latenza e reattività immediata**: Il riconoscimento vocale in tempo reale lato client fornisce un riscontro visivo istantaneo della trascrizione mentre l'utente parla.
* **Affidabilità tollerante ai guasti**: Se il modello dedicato Gemma4 non riesce a rispondere, il sistema passa automaticamente a Gemini 3.5 Flash-Lite. Se la generazione vocale lato server fallisce, il browser sintetizza immediatamente il testo in locale tramite la Web Speech API.
* **Privacy e funzionamento offline**: Il pattern di integrazione Piper/Sherpa-ONNX garantisce che le app client mobile possano eseguire la generazione vocale interamente sul dispositivo, risparmiando banda del server e tutelando la privacy dell'utente.

---

## 2. Manuale utente completo

### Topologia dell'interfaccia visiva (Pannello chat dello Stilista)

```text
+---------------------------------------------------------+
| [<-] Stilista IA                     [Sessioni]     [ ] |
+---------------------------------------------------------+
|                                                         |
|  (IA) Ecco una proposta di outfit elegante...           |
|      [================== Lettore forma d'onda =======]  |
|                                                         |
|  (Utente) "Che scarpe stanno bene con queste            |
|            sneaker verdi?"                              |
|                                                         |
|  (IA) Ti consiglio di abbinarle a dei chino beige.      |
|      +-------------------------------------------+      |
|      | [Altoparlante] Riproduci risposta         |      |
|      |                (השמע תשובה)               |      |
|      +-------------------------------------------+      |
|                                                         |
+---------------------------------------------------------+
| [📷] [🎤 Tieni/Tocca] [ Scrivi il tuo messaggio...  ] [>]|
+---------------------------------------------------------+
```

### Percorsi di utilizzo e flussi di lavoro

#### 1. Modalità richiesta vocale (Input Speech-to-Text)
* **Avvio registrazione**: L'utente tocca il pulsante del microfono (`[🎤]`) nella barra di inserimento dello stilista.
* **STT del browser (principale)**: Sui browser supportati (es. Chrome, Safari), il sistema richiede le autorizzazioni per il microfono e richiama `window.SpeechRecognition`. Le trascrizioni provvisorie appaiono in tempo reale nella barra di inserimento.
* **Registrazione / Fallback (alternativa)**: Sui browser privi di API di riconoscimento vocale (es. Firefox Desktop), l'interfaccia passa alla registrazione di frammenti audio WebM grezzi tramite `MediaRecorder`.
* **Invio**: Al termine del parlato, il testo della richiesta viene compilato e inviato automaticamente. Se è stata usata la registrazione di fallback, il binario audio viene impacchettato in un `MultipartForm` sotto `voice_audio` e analizzato dal backend.

#### 2. Modalità risposta vocale (Output Text-to-Speech)
* **Riproduzione automatica**: Dopo che lo Stilista IA ha elaborato la richiesta, la risposta viene riprodotta automaticamente se viene generato l'audio dal server.
* **Riascolto manuale**: Ogni scheda messaggio dell'IA include un pulsante dinamico etichettato **Riproduci risposta** (o varianti localizzate come **השמע תשובה**). Sul web, facendo clic l'audio sintetizzato viene riprodotto nuovamente; nell'app mobile, la risposta viene pronunciata sul dispositivo (voce Piper offline, oppure la voce di sistema Android per ebraico e giapponese).
* **Arresto rapido**: Facendo clic sul pulsante durante la riproduzione, il flusso audio viene interrotto immediatamente.

### Gestione degli errori e feedback all'utente
* **Autorizzazioni microfono negate**: Il frontend intercetta gli errori di autorizzazione e mostra una notifica toast che invita l'utente ad abilitare l'accesso al microfono nelle impostazioni del browser.
* **Fallback per browser non supportati**: Se il browser non dispone del riconoscimento nativo, l'interfaccia ripiega in sicurezza sull'inserimento testuale standard.
* **Silenzio Text-to-Speech**: Se la sintesi vocale fallisce, viene registrata una traccia dell'errore nella console e l'interfaccia ripristina il pulsante vocale allo stato inattivo per evitare blocchi dell'interfaccia.

---

## 3. Analisi approfondita dello stack tecnologico e delle funzionalità

### Orchestrazione centrale e IA/Logica

#### Speech-to-Text a doppio livello (`stt_service.py`)
L'orchestratore backend utilizza `EyesSTTService` per implementare un sistema di trascrizione a doppio percorso resiliente e tollerante ai guasti:
1. **Percorso container dedicato (Gemma4)**: Quando `EYES_PROVIDER=gemma` è attivo, il servizio invia una richiesta `POST` con il file audio allo spazio del container Gemma4 (`EYES_GEMMA_SPACE_URL`).
2. **Percorso multimodale nativo (Gemini 3.5 Flash-Lite)**: Se il container Gemma fallisce o viene aggirato, subentra `GeminiSTTService`. I byte audio vengono convertiti in un oggetto multimodale inline ed elaborati direttamente da Gemini:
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

#### TTS multimodale lato server (`tts_service.py`)
Anziché affidarsi ad API audio cloud di terze parti, DressApp sfrutta la sintesi vocale nativa di **Gemini Flash TTS** (`gemini-3.8-flash-tts`):
* **Configurazione del modello audio**: La richiesta chiede esplicitamente a Gemini di rispondere in formato audio:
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
* **Estrazione del payload**: Il backend estrae i byte audio restituiti dalle parti `inline_data.data` del candidato, li codifica in base64 e li invia al frontend.

---

### Pipeline di dati e contesto

#### Pipeline API backend (`logic.py`)
Quando una richiesta per lo stilista raggiunge il backend:
1. `logic.py` verifica se è stato fornito `voice_audio`. In caso affermativo, richiama `stt_service.transcribe` per convertire l'audio in una trascrizione testuale.
2. La trascrizione viene elaborata da Stylist Brain per generare un consiglio contestuale.
3. Il testo generato viene passato a `tts_service.speak_to_bytes` utilizzando la voce preferita dell'utente.
4. I byte di output vengono convertiti in base64 e restituiti in `tts_audio_base64`.
5. Ogni fase registra la propria latenza (`whisper_ms`, `stylist_brain_ms`, `tts_ms`) per monitorare le prestazioni.

---

### Architettura frontend e client

#### Wrapper Web Speech API (`speech.js`)
* **Mappatura BCP-47**: Il frontend mappa i codici lingua locali a 2 lettere nei rispettivi equivalenti BCP-47 completi (es. `he` -> `he-IL`, `ar` -> `ar-SA`) per recuperare le corrette voci regionali di sintesi vocale.
* **Garanzia di caricamento delle voci**: Chrome e Safari caricano le voci native di sistema in modo asincrono. Il frontend inizializza le voci tramite un listener racchiuso in una promise sull'evento `voiceschanged`:
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **Gerarchia di corrispondenza delle voci**: Se manca la voce regionale esatta, il sistema ripiega sul prefisso della lingua principale o sul codice lingua semplice prima di utilizzare l'inglese standard come predefinito.

#### Fallback TTS locale
Se il backend non restituisce `tts_audio_base64` (o se è nullo), il frontend sfrutta il motore di sintesi vocale nativo del browser client:
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### Blueprint Piper TTS offline su dispositivo (pod client mobile)
Per le piattaforme mobile (Expo / React Native, Android nativo e iOS nativo) in cui è necessario bypassare i server per operare offline:
* **Baseline di motore e runtime**: Punta a **Piper TTS `v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)) e **Sherpa-ONNX `v1.13.8`** (`k2-fsa/sherpa-onnx`, che include `onnxruntime v1.28.2`).
* **Capacità di Piper `v1.8.0`**: Supporta lo streaming su modelli suddivisi (`model.encoder.onnx` + `model.decoder.onnx` con ~0,2 s di tempo al primo audio in `libpiper`), `HebrewPhonemizer` (segni diacritici/niqqud basati su Nakdimon), thailandese nativo (`TLTK`), validazione rigorosa dei fonemi tramite `ValueError` ed esecuzione multi-thread di `onnxruntime` ~3× più veloce.
* **Binding mobile Sherpa-ONNX `v1.13.8`**:
  * **React Native / Expo (SDK 57, RN 0.86.3)**: Richiede **EAS Dev Client / `npx expo prebuild`** (non Expo Go). Candidato TurboModule principale `react-native-sherpa-onnx` (`XDcobra`, include il plugin di config Expo, attualmente fissato su `v1.12.x`), oppure alternativa multipiattaforma `@siteed/sherpa-onnx.rn` (`v1.3.1`, iOS/Android/Web WASM).
  * **Android nativo (Kotlin)**: JitPack `com.github.k2-fsa:sherpa-onnx:v1.13.8` utilizzando `OfflineTtsVitsModelConfig` all'interno di `OfflineTtsModelConfig` -> `OfflineTtsConfig`.
  * **iOS nativo (Swift)**: Swift Package Manager (`Package.swift`, correzioni SPM iOS nella `v1.13.6+`) o `.xcframework` (`./build-ios.sh`) utilizzando `SherpaOnnxOfflineTtsConfig`.
* **Architettura dei componenti**:
  1. **Modello e configurazione (`*.onnx` o suddivisi `*.encoder.onnx` + `*.decoder.onnx`, `*.onnx.json`)**: Pesi vocali pre-addestrati scaricati su richiesta.
  2. **Token (`tokens.txt`)**: Mappa i fonemi ai livelli di output specifici del modello.
  3. **Lessico (`lexicon.txt`, facoltativo)**: Mappa direttamente le parole ai suoni fonetici.
  4. **Fonemizzatore (`espeak-ng-data`)**: Risorse compilate che eseguono la traduzione fonemica specifica della lingua sul dispositivo.
* **Mappatura predefinita per 13 lingue**: L'app imposta automaticamente `preferred_voice_id` durante la registrazione o al cambio lingua, eliminando configurazioni manuali tramite menu a discesa. Undici lingue utilizzano voci Piper offline; ebraico e giapponese utilizzano la voce di sistema Android (`expo-speech`):
  * **Inglese (`en`)**: `en_US-ryan-medium` (Piper)
  * **Ebraico (`he`)**: `he_IL-hebrew-medium` (voce di sistema Android `he-il-x-heb-local`; il modello Piper ebraico richiede un fonemizzatore che Sherpa-ONNX non include)
  * **Arabo (`ar`)**: `ar_JO-kareem-low` (Piper)
  * **Spagnolo (`es`)**: `es_ES-carl-medium` (Piper)
  * **Francese (`fr`)**: `fr_FR-siwis-medium` (Piper)
  * **Tedesco (`de`)**: `de_DE-thorsten-medium` (Piper)
  * **Italiano (`it`)**: `it_IT-riccardo-medium` (Piper)
  * **Portoghese (`pt`)**: `pt_BR-faber-medium` (Piper)
  * **Olandese (`nl`)**: `nl_NL-alex-medium` (Piper)
  * **Russo (`ru`)**: `ru_RU-dmitri-medium` (Piper)
  * **Cinese (`zh`)**: `zh_CN-huayan-medium` (Piper)
  * **Giapponese (`ja`)**: `ja_JP-koko-medium` (voce di sistema Android; non è pubblicato alcun archivio Piper)
  * **Hindi (`hi`)**: `hi_IN-rohan-medium` (Piper)
* **Come distribuito in `apps/mobile`**: L'app utilizza `@siteed/sherpa-onnx.rn@1.3.1` (runtime Sherpa-ONNX `v1.13.0`) con una correzione `patch-package` per il suo `Tts.kt` in Kotlin. Gli archivi vocali vengono scaricati una sola volta dalla release `tts-models` di `k2-fsa/sherpa-onnx`. Vedi `piper_integration.md`, sezione 4, per la mappa del codice, le lezioni apprese e la checklist di test.
