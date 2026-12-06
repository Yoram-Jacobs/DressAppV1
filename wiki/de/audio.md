# DressApp Audio- & Spracharchitektur: STT & TTS im Detail

Dieses Dokument bietet eine umfassende technische Aufschlüsselung, Architekturanalyse und Bedienungsanleitung für die Speech-to-Text- (STT) und Text-to-Speech-Subsysteme (TTS) innerhalb des DressApp-Ökosystems. Es beschreibt sowohl die serverseitigen multimodalen KI-Pipelines als auch die lokalen Sprach-Fallbacks für Web- und Mobile-Clients.

---

## 1. Management-Zusammenfassung & Nutzenversprechen

### Überblick
DressApp integriert ein zweistufiges, hochgradig ausfallsicheres Audiosystem, das eine immersive, freihändige Gesprächsschleife mit dem virtuellen KI-Stylisten ermöglicht. Das System unterstützt vollständige bidirektionale Sprachinteraktion:
* **Speech-to-Text (STT)**: Transkribiert Sprachbefehle der Nutzerinnen und Nutzer für Kleiderschrank-Abfragen, Outfit-Erstellungen und Stilberatung. Das System routet automatisch zwischen einem lokalen Gemma4-Sidecar-Container und dem nativen multimodalen Endpoint Gemini 3.5 Flash-Lite von Google.
* **Text-to-Speech (TTS)**: Wandelt die Outfit-Empfehlungen des virtuellen Stylisten in hochwertige gesprochene Audioausgaben um. Serverseitig kommt die native Audio-Generierung von Gemini zum Einsatz, ergänzt durch automatische clientseitige Web-Speech-Synthese sowie offline-fähige On-Device-Piper-TTS-Engines für mobile Pods.

### Architekturfluss

```mermaid
graph TD
    User(["Nutzer"]) -->|Spracheingabe| FE["React Frontend"]
    
    subgraph ClientSide["Client-Seite (Browser / Mobile)"]
        FE -->|1. Web Speech API STT| LocalSTT["Lokale Spracherkennung"]
        FE -->|2. Mikrofonaufnahme| WebM["Audio-Blob: audio/webm"]
        LocalSTT -->|Text-Transkript| TextQuery["Texteingabefeld"]
    end

    WebM -->|POST /api/v1/stylist| API["FastAPI-Gateway"]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph BackendServices["Backend-Dienste"]
        API --> STT["STT-Dienst: EyesSTTService"]
        STT -->|Override prüfen| Provider{"Anbieter?"}
        Provider -->|Gemma| Gemma["Gemma4-Sidecar-Container"]
        Provider -->|Gemini| GeminiSTT["Gemini 3.5 Flash-Lite Multimodal"]
        Gemma -->|Fallback| GeminiSTT
        
        API --> Brain["Stylist-Brain-Dienst"]
        Brain -->|Textantwort| TTS["TTS-Dienst: GeminiTTSService"]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS["Gemini Flash TTS"]
    end

    GeminiTTS -->|Rohe Audio-Bytes| TTS
    TTS -->|Base64-kodiert| API
    API -->|JSON-Antwort: tts_audio_base64| FE
    
    FE -->|Dekodieren & Abspielen| Playback["HTML-Audio- / Waveform-Player"]
    FE -->|Fallback ohne Server-Audio| LocalTTS["Web Speech API: speechSynthesis"]
```

### Nutzenversprechen für Anwender
* **Nahtlose Interaktion**: Sie können Styling-Fragen beschreiben, Kleidungsstücke abfragen und Outfit-Kombinationen vollständig freihändig anfordern.
* **Geringe Latenz & hohe Reaktionsgeschwindigkeit**: Die clientseitige Echtzeit-Spracherkennung liefert während des Sprechens sofortiges visuelles Transkriptions-Feedback.
* **Ausfallsicherheit (Fail-Safe)**: Fällt das dedizierte Gemma4-Modell aus, wechselt das System automatisch auf Gemini 3.5 Flash-Lite. Scheitert die serverseitige Sprachgenerierung, synthetisiert der Browser den Text unmittelbar lokal über die Web Speech API.
* **Datenschutz & Offline-Fähigkeit**: Das Piper-/Sherpa-ONNX-Integrationsmuster ermöglicht mobilen Client-Apps eine vollständige Sprachgenerierung direkt auf dem Gerät, spart Server-Bandbreite und schützt Ihre Privatsphäre.

---

## 2. Umfassendes Benutzerhandbuch

### Visuelle Oberflächentopologie (Stylist-Chat-Panel)

```text
+---------------------------------------------------------+
| [<-] KI-Stylist                      [Sitzungsliste] [ ]|
+---------------------------------------------------------+
|                                                         |
|  (KI) Hier ist eine elegante Outfit-Empfehlung...       |
|      [================== Waveform-Player ============]  |
|                                                         |
|  (Nutzer) "Welche Schuhe passen zu diesen Sneakern?"    |
|                                                         |
|  (KI) Ich empfehle dazu beige Chinohosen.               |
|      +-------------------------------------------+      |
|      | [Lautsprecher] Antwort abspielen          |      |
|      +-------------------------------------------+      |
|                                                         |
+---------------------------------------------------------+
| [📷] [🎤 Halten/Tippen]      [ Nachricht eingeben... ] [>]|
+---------------------------------------------------------+
```

### Betriebsmodi & Abläufe

#### 1. Sprachabfrage-Modus (Speech-to-Text-Eingabe)
* **Aufnahme starten**: Tippen Sie in der Eingabeleiste des Stylisten auf die Mikrofon-Schaltfläche (`[🎤]`).
* **Browser-STT (Primär)**: In unterstützten Browsern (z. B. Chrome, Safari) fordert das System Mikrofonberechtigungen an und ruft `window.SpeechRecognition` auf. Vorläufige Transkripte erscheinen in Echtzeit im Eingabefeld.
* **Aufnahme/Fallback (Alternativ)**: In Browsern ohne integrierte Spracherkennungs-APIs (z. B. Firefox Desktop) zeichnet die Oberfläche automatisch rohe WebM-Audio-Chunks über `MediaRecorder` auf.
* **Absenden**: Sobald Sie aufhören zu sprechen, wird die Textanfrage automatisch übernommen und gesendet. Kam die Fallback-Aufnahme zum Einsatz, wird die Audiodatei als `MultipartForm` unter `voice_audio` verpackt und im Backend analysiert.

#### 2. Gesprochener Antwortmodus (Text-to-Speech-Ausgabe)
* **Automatische Wiedergabe**: Nachdem der KI-Stylist Ihre Anfrage verarbeitet hat, wird die Antwort automatisch abgespielt, sofern Server-Audio erzeugt wurde.
* **Manuelle Wiederholung**: Jede KI-Nachrichtenkarte enthält eine dynamische Schaltfläche mit der Beschriftung **Antwort abspielen** (oder lokalisierte Varianten wie **Play reply**). Im Web streamt ein Klick darauf das synthetisierte Audio erneut; in der Mobile-App spricht sie die Antwort direkt auf dem Gerät (Offline-Piper-Stimme oder die Android-Systemstimme für Hebräisch und Japanisch).
* **Stopp per Klick**: Klicken Sie während der Wiedergabe erneut auf die Schaltfläche, wird der Audiostream sofort beendet.

### Fehlerbehandlung & Nutzer-Feedback
* **Verweigerte Mikrofonberechtigung**: Das Frontend fängt Berechtigungsfehler ab und zeigt eine Toast-Benachrichtigung mit dem Hinweis an, den Mikrofonzugriff in den Browsereinstellungen zu aktivieren.
* **Fallback für nicht unterstützte Browser**: Fehlt dem Browser eine native Spracherkennung, fällt die Benutzeroberfläche sicher auf Standard-Texteingaben zurück.
* **Stille bei TTS-Fehlern**: Schlägt die Sprachsynthese fehl, wird der Fehler in der Konsole protokolliert und die Sprachschaltfläche wieder in den Ruhezustand zurückgesetzt, um ein Blockieren der Schaltfläche zu verhindern.

---

## 3. Technologie-Stack & Detailanalyse

### Kernorchestrierung & KI-Logik

#### Zweistufiges Speech-to-Text (`stt_service.py`)
Der Backend-Orchestrator nutzt `EyesSTTService`, um ein robustes, ausfallsicheres Dual-Path-Transkriptionssystem bereitzustellen:
1. **Dedizierter Container-Pfad (Gemma4)**: Ist `EYES_PROVIDER=gemma` aktiv, sendet der Dienst eine `POST`-Anfrage mit der Audiodatei an den Gemma4-Container-Space (`EYES_GEMMA_SPACE_URL`).
2. **Nativer multimodaler Pfad (Gemini 3.5 Flash-Lite)**: Fällt der Gemma-Container aus oder wird umgangen, übernimmt `GeminiSTTService`. Die Audio-Bytes werden in ein Inline-Multimodal-Objekt umgewandelt und direkt von Gemini verarbeitet:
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

#### Multimodales serverseitiges TTS (`tts_service.py`)
Statt auf externe Cloud-Audio-APIs von Drittanbietern zurückzugreifen, nutzt DressApp die native Sprachsynthese von **Gemini Flash TTS** (`gemini-3.8-flash-tts`):
* **Audiomodell-Konfiguration**: Die Anfrage weist Gemini ausdrücklich an, im Audioformat zu antworten:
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
* **Payload-Extraktion**: Das Backend extrahiert die zurückgegebenen Audio-Bytes aus den `inline_data.data`-Teilen des Antwortkandidaten, kodiert sie in Base64 und sendet sie an das Frontend zurück.

---

### Daten- & Kontext-Pipelines

#### Backend-API-Pipeline (`logic.py`)
Sobald eine Stylist-Anfrage im Backend eintrifft:
1. `logic.py` prüft, ob `voice_audio` übermittelt wurde. Falls ja, wird `stt_service.transcribe` aufgerufen, um das Audio in ein Text-Transkript aufzulösen.
2. Das Transkript wird vom Stylist Brain verarbeitet, um eine kontextbezogene Empfehlung zu generieren.
3. Der erzeugte Text wird mit der bevorzugten Stimme an `tts_service.speak_to_bytes` übergeben.
4. Die Ausgabe-Bytes werden in Base64 konvertiert und in `tts_audio_base64` zurückgegeben.
5. Jede Stufe protokolliert ihre Latenz (`whisper_ms`, `stylist_brain_ms`, `tts_ms`) zur Leistungsüberwachung.

---

### Frontend- & Client-Architektur

#### Web-Speech-API-Wrapper (`speech.js`)
* **BCP-47-Zuordnung**: Das Frontend ordnet zweistellige lokale Sprachcodes ihren vollständigen BCP-47-Pendants zu (z. B. `he` -> `he-IL`, `ar` -> `ar-SA`), um die passenden regionalen Sprachsynthese-Stimmen abzurufen.
* **Sicheres Laden der Stimmen**: Chrome und Safari laden Systemstimmen asynchron. Das Frontend lädt die Stimmen über einen Promise-umschlossenen Listener auf das `voiceschanged`-Ereignis vor:
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **Stimmenabgleich-Hierarchie**: Fehlt die exakte regionale Stimme, fällt das System auf das übergeordnete Sprachpräfix oder den reinen Sprachcode zurück, bevor Standard-Englisch als Fallback gewählt wird.

#### Lokaler TTS-Fallback
Gibt das Backend kein `tts_audio_base64` zurück (oder ist der Wert `null`), nutzt das Frontend die native Text-to-Speech-Engine des Client-Browsers:
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### On-Device-Piper-Offline-TTS-Blueprint (Mobile Client Pods)
Für mobile Plattformen (Expo / React Native, natives Android und natives iOS), auf denen Server für den Offline-Betrieb umgangen werden sollen:
* **Engine- & Runtime-Basis**: Zielt auf **Piper TTS `v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)) und **Sherpa-ONNX `v1.13.8`** (`k2-fsa/sherpa-onnx`, inklusive `onnxruntime v1.28.2`).
* **Fähigkeiten von Piper `v1.8.0`**: Unterstützt Split-Model-Streaming (`model.encoder.onnx` + `model.decoder.onnx` mit ca. 0,2 s Time-to-First-Audio in `libpiper`), `HebrewPhonemizer` (Nakdimon-basierte Diakritika/Niqqud), natives Thai (`TLTK`), strikte `ValueError`-Phonemvalidierung sowie ca. 3× schnellere Multi-Thread-Ausführung über `onnxruntime`.
* **Mobile Bindings für Sherpa-ONNX `v1.13.8`**:
  * **React Native / Expo (SDK 57, RN 0.86.3)**: Erfordert **EAS Dev Client / `npx expo prebuild`** (kein Expo Go). Primärer TurboModule-Kandidat ist `react-native-sherpa-onnx` (`XDcobra`, inklusive Expo-Config-Plugin, derzeit auf `v1.12.x` fixiert) oder das plattformübergreifende `@siteed/sherpa-onnx.rn` (`v1.3.1`, iOS/Android/Web WASM).
  * **Natives Android (Kotlin)**: JitPack `com.github.k2-fsa:sherpa-onnx:v1.13.8` mit `OfflineTtsVitsModelConfig` innerhalb von `OfflineTtsModelConfig` -> `OfflineTtsConfig`.
  * **Natives iOS (Swift)**: Swift Package Manager (`Package.swift`, iOS-SPM-Korrekturen ab `v1.13.6+`) oder `.xcframework` (`./build-ios.sh`) mit `SherpaOnnxOfflineTtsConfig`.
* **Komponentenarchitektur**:
  1. **Modell & Konfiguration (`*.onnx` oder geteilt `*.encoder.onnx` + `*.decoder.onnx`, `*.onnx.json`)**: Vortrainierte Stimmgewichte, die bei Bedarf heruntergeladen werden.
  2. **Tokens (`tokens.txt`)**: Ordnet Phoneme den spezifischen Ausgabeschichten des Modells zu.
  3. **Lexikon (`lexicon.txt`, optional)**: Ordnet Wörter direkt phonetischen Lauten zu.
  4. **Phonemizer (`espeak-ng-data`)**: Kompilierte Assets, die die sprachspezifische Phonem-Übersetzung direkt auf dem Gerät ausführen.
* **Standardzuordnung für 13 Sprachen**: Die App setzt `preferred_voice_id` bei der Registrierung oder beim Sprachwechsel automatisch, sodass keine manuellen Auswahlmenüs erforderlich sind. Elf Sprachen nutzen Offline-Piper-Stimmen; Hebräisch und Japanisch nutzen die Android-Systemstimme (`expo-speech`):
  * **Englisch (`en`)**: `en_US-ryan-medium` (Piper)
  * **Hebräisch (`he`)**: `he_IL-hebrew-medium` (Android-Systemstimme `he-il-x-heb-local`; das hebräische Piper-Modell benötigt einen Phonemizer, den Sherpa-ONNX nicht enthält)
  * **Arabisch (`ar`)**: `ar_JO-kareem-low` (Piper)
  * **Spanisch (`es`)**: `es_ES-carl-medium` (Piper)
  * **Französisch (`fr`)**: `fr_FR-siwis-medium` (Piper)
  * **Deutsch (`de`)**: `de_DE-thorsten-medium` (Piper)
  * **Italienisch (`it`)**: `it_IT-riccardo-medium` (Piper)
  * **Portugiesisch (`pt`)**: `pt_BR-faber-medium` (Piper)
  * **Niederländisch (`nl`)**: `nl_NL-alex-medium` (Piper)
  * **Russisch (`ru`)**: `ru_RU-dmitri-medium` (Piper)
  * **Chinesisch (`zh`)**: `zh_CN-huayan-medium` (Piper)
  * **Japanisch (`ja`)**: `ja_JP-koko-medium` (Android-Systemstimme; kein Piper-Archiv veröffentlicht)
  * **Hindi (`hi`)**: `hi_IN-rohan-medium` (Piper)
* **Ausgelieferter Stand in `apps/mobile`**: Die App verwendet `@siteed/sherpa-onnx.rn@1.3.1` (Sherpa-ONNX-Runtime `v1.13.0`) mit einem `patch-package`-Fix für die Kotlin-Datei `Tts.kt`. Stimmarchive werden einmalig aus dem `tts-models`-Release von `k2-fsa/sherpa-onnx` heruntergeladen. Siehe `piper_integration.md`, Abschnitt 4, für die Code-Übersicht, Erkenntnisse und die Test-Checkliste.
