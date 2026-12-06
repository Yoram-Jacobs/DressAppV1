# DressApp Audio- en Spraakarchitectuur: Diepgaande Analyse van STT & TTS

Dit document biedt een uitgebreid technisch overzicht, een architectuuranalyse en een gebruikershandleiding voor de Speech-to-Text (STT)- en Text-to-Speech (TTS)-subsystemen binnen het DressApp-ecosysteem. Het beschrijft zowel de multimodale AI-pipelines aan de serverzijde als de lokale spraakfallbacks voor web- en mobiele clients.

---

## 1. Managementsamenvatting & Waardepropositie

### Overzicht op hoofdniveau
DressApp integreert een tweetraps, uiterst veerkrachtig audiosysteem dat is ontworpen om een meeslepende, handsfree gesprekslus met de AI Virtuele Stylist te bieden. Het systeem ondersteunt volledige bidirectionele spraak:
* **Speech-to-Text (STT)**: Zet gesproken opdrachten van de gebruiker om in tekst voor kastzoekopdrachten, outfitcreatie en stijladvies. Het schakelt automatisch tussen een on-premises Gemma4-sidecarcontainer en Google's native multimodale Gemini 3.5 Flash-Lite-eindpunt.
* **Text-to-Speech (TTS)**: Synthetiseert het outfitadvies van de Virtuele Stylist tot gesproken audio van hoge kwaliteit. Dit maakt op serverniveau gebruik van Gemini's native audiogeneratie, met automatische client-side Web Speech-synthese en on-device offline Piper TTS-engines voor mobiele pods.

### Architectuurstroom

```mermaid
graph TD
    User([Gebruiker]) -->|Spraakinvoer| FE[React-frontend]
    
    subgraph Clientzijde (Browser / Mobiel)
        FE -->|1. Web Speech API STT| LocalSTT[Lokale spraakherkenning]
        FE -->|2. Microfoonopname| WebM[Audioblob: audio/webm]
        LocalSTT -->|Teksttranscriptie| TextQuery[Tekstinvoerveld]
    end

    WebM -->|POST /api/v1/stylist| API[FastAPI-gateway]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph Backendservices
        API --> STT[STT-service: EyesSTTService]
        STT -->|Overschrijving controleren| Provider{Provider?}
        Provider -->|Gemma| Gemma[Gemma4-sidecarcontainer]
        Provider -->|Gemini| GeminiSTT[Gemini 3.5 Flash-Lite Multimodal]
        Gemma -->|Fallback| GeminiSTT
        
        API --> Brain[Stylist Brain-service]
        Brain -->|Tekstantwoord| TTS[TTS-service: GeminiTTSService]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS[Gemini Flash TTS]
    end

    GeminiTTS -->|Ruwe audiobytes| TTS
    TTS -->|Base64-gecodeerd| API
    API -->|JSON-antwoord: tts_audio_base64| FE
    
    FE -->|Decoderen en afspelen| Playback[HTML Audio- / Waveform-speler]
    FE -->|Fallback zonder serveraudio| LocalTTS[Web Speech API: speechSynthesis]
```

### Waardepropositie voor de gebruiker
* **Wrijvingsloze interactie**: Gebruikers kunnen stijldilemma's beschrijven, kledingstukken opzoeken en outfitcombinaties aanvragen volledig handsfree.
* **Lage latentie & hoge responsiviteit**: Real-time spraakherkenning aan de clientzijde geeft directe visuele transcriptiefeedback terwijl de gebruiker spreekt.
* **Foutbestendige robuustheid**: Als het speciale Gemma4-model uitvalt, schakelt het systeem automatisch terug naar Gemini 3.5 Flash-Lite. Als spraakgeneratie op de server mislukt, synthetiseert de browser de tekst onmiddellijk lokaal via de Web Speech API.
* **Privacy & offline mogelijkheden**: Het Piper/Sherpa-ONNX-integratiepatroon zorgt ervoor dat mobiele clientapps spraakgeneratie volledig op het apparaat kunnen uitvoeren, wat serverbandbreedte bespaart en de privacy van de gebruiker beschermt.

---

## 2. Uitgebreide gebruikershandleiding

### Visuele interfacetopologie (Stylist-chatpaneel)

```text
+---------------------------------------------------------+
| [<-] AI-stylist                      [Sessielijst]  [ ] |
+---------------------------------------------------------+
|                                                         |
|  (AI) Hier is een stijlvol outfitadvies...              |
|      [================== Waveform-speler ============]  |
|                                                         |
|  (Gebruiker) "Welke schoenen passen bij groene sneakers?"|
|                                                         |
|  (AI) Ik raad aan ze te combineren met een beige chino. |
|      +-------------------------------------------+      |
|      | [Volumepictogram] Afspelen (השמע תשובה)   |      |
|      +-------------------------------------------+      |
|                                                         |
+---------------------------------------------------------+
| [📷] [🎤 Ingedrukt/Tik] [ Typ je bericht...         ] [>]|
+---------------------------------------------------------+
```

### Stap-voor-stap modus- en workflowhandleidingen

#### 1. Spraakzoekmodus (Speech-to-Text-invoer)
* **Opname starten**: De gebruiker tikt op de microfoonknop (`[🎤]`) in de invoerbalk van de stylist.
* **Browser-STT (primair)**: In ondersteunde browsers (bijv. Chrome, Safari) vraagt het systeem om microfoonrechten en roept `window.SpeechRecognition` aan. Tussentijdse transcripties verschijnen in real-time in de invoerbalk.
* **Opname/fallback (alternatief)**: In browsers zonder API's voor spraakherkenning (bijv. Firefox Desktop) neemt de interface standaard ruwe WebM-audiochunks op via `MediaRecorder`.
* **Verzenden**: Zodra het spreken stopt, wordt de tekstvraag automatisch ingevuld en verzonden. Als de fallback-opname werd gebruikt, wordt de audiobinary verpakt in een `MultipartForm` onder `voice_audio` en op de backend geanalyseerd.

#### 2. Gesproken antwoordmodus (Text-to-Speech-uitvoer)
* **Automatisch afspelen**: Nadat de AI-stylist een verzoek heeft verwerkt, wordt het antwoord automatisch afgespeeld als er serveraudio is gegenereerd.
* **Handmatig opnieuw afspelen**: Elke AI-berichtkaart bevat een dynamische knop met het label **Antwoord afspelen** (of gelokaliseerde varianten zoals **השמע תשובה**). Op het web wordt door erop te klikken de gesynthetiseerde audio opnieuw gestreamd; in de mobiele app spreekt deze het antwoord op het apparaat uit (offline Piper-stem, of de Android-systeemstem voor Hebreeuws en Japans).
* **Stoppen wisselen**: Door op de knop te klikken terwijl de audio speelt, wordt de audiostream direct geannuleerd.

### Foutafhandeling & gebruikersfeedback
* **Microfoonrechten geweigerd**: De frontend vangt permissiefouten op en toont een toastmelding waarin de gebruiker wordt gevraagd microfoontoegang in te schakelen in de browserinstellingen.
* **Fallbacks voor niet-ondersteunde browsers**: Als de browser geen native spraakherkenning biedt, valt de UI veilig terug op standaardinvoer via tekst.
* **Stilte bij Text-to-Speech**: Als spraaksynthese mislukt, legt een consoletrace de fout vast en zet de interface de spraakknop terug in de ruststand om vastlopen van de knop te voorkomen.

---

## 3. Technologiestack & Diepgaande Capaciteitsanalyse

### Kernorkestratie & AI/Logica

#### Tweetraps Speech-to-Text (`stt_service.py`)
De backend-orchestrator gebruikt `EyesSTTService` om een robuust, fouttolerant transcriptiesysteem met twee paden te implementeren:
1. **Speciaal containerpad (Gemma4)**: Wanneer `EYES_PROVIDER=gemma` actief is, dient de service een `POST`-verzoek met het audiobestand in bij de Gemma4-containerruimte (`EYES_GEMMA_SPACE_URL`).
2. **Native multimodaal pad (Gemini 3.5 Flash-Lite)**: Als de Gemma-container faalt of wordt overgeslagen, neemt `GeminiSTTService` het over. De audiobytes worden geconverteerd naar een inline multimodaal object en rechtstreeks door Gemini verwerkt:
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

#### Multimodale server-side TTS (`tts_service.py`)
In plaats van te vertrouwen op cloud-audio-API's van derden, gebruikt DressApp de native spraaksynthese van **Gemini Flash TTS** (`gemini-3.8-flash-tts`):
* **Audiomodelconfiguratie**: Het verzoek vraagt Gemini expliciet om in audioformaat te reageren:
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
* **Payload-extractie**: De backend haalt de geretourneerde audiobytes uit de `inline_data.data`-onderdelen van de kandidaat, codeert ze naar base64 en stuurt ze terug naar de frontend.

---

### Data- en Contextpipelines

#### Backend-API-pipeline (`logic.py`)
Wanneer een stylist-vraag de backend bereikt:
1. `logic.py` controleert of `voice_audio` is meegegeven. Zo ja, dan roept het `stt_service.transcribe` aan om de audio om te zetten in een teksttranscriptie.
2. De transcriptie wordt verwerkt door de Stylist Brain om een contextueel advies te genereren.
3. De gegenereerde tekst wordt doorgegeven aan `tts_service.speak_to_bytes` met de voorkeursstem van de gebruiker.
4. De uitvoerbytes worden omgezet in base64 en geretourneerd in `tts_audio_base64`.
5. Elke fase logt zijn latentie (`whisper_ms`, `stylist_brain_ms`, `tts_ms`) om de prestaties te monitoren.

---

### Frontend- en Clientarchitectuur

#### Web Speech API-wrapper (`speech.js`)
* **BCP-47-koppeling**: De frontend koppelt lokale 2-letterige taalcodes aan hun volledige BCP-47-tegenhangers (bijv. `he` -> `he-IL`, `ar` -> `ar-SA`) om de juiste regionale spraaksynthesestemmen op te halen.
* **Controleren of stemmen zijn geladen**: Chrome en Safari laden systeem-native stemmen asynchroon. De frontend laadt stemmen vooraf met behulp van een in een Promise verpakte listener op het `voiceschanged`-event:
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **Hiërarchie voor stemmatching**: Als de exacte regionale stem ontbreekt, valt het systeem terug op het bovenliggende taalvoorvoegsel of de kale taalcode voordat het overschakelt op standaard Engels.

#### Lokale TTS-fallback
Als de backend geen `tts_audio_base64` retourneert (of als deze `null` is), gebruikt de frontend de native tekst-naar-spraak-engine van de clientbrowser:
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### On-Device Piper Offline TTS-blauwdruk (mobiele client-pods)
Voor mobiele platforms (Expo / React Native, Native Android en Native iOS) waar servers moeten worden omzeild voor offline gebruik:
* **Engine- & runtimebasislijn**: Gericht op **Piper TTS `v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)) en **Sherpa-ONNX `v1.13.8`** (`k2-fsa/sherpa-onnx`, inclusief `onnxruntime v1.28.2`).
* **Mogelijkheden van Piper `v1.8.0`**: Ondersteunt gesplitste modelstreaming (`model.encoder.onnx` + `model.decoder.onnx` met ~0,2 s tijd tot eerste audio in `libpiper`), `HebrewPhonemizer` (op Nakdimon gebaseerde diakritische tekens/niqqud), native Thais (`TLTK`), strikte `ValueError`-foneemvalidatie en ~3× snellere multi-threaded `onnxruntime`-uitvoering.
* **Mobiele bindings van Sherpa-ONNX `v1.13.8`**:
  * **React Native / Expo (SDK 57, RN 0.86.3)**: Vereist **EAS Dev Client / `npx expo prebuild`** (geen Expo Go). Primaire TurboModule-kandidaat `react-native-sherpa-onnx` (`XDcobra`, inclusief Expo config plugin, momenteel vastgezet op `v1.12.x`), of platformonafhankelijk `@siteed/sherpa-onnx.rn` (`v1.3.1`, iOS/Android/Web WASM).
  * **Native Android (Kotlin)**: JitPack `com.github.k2-fsa:sherpa-onnx:v1.13.8` met `OfflineTtsVitsModelConfig` binnen `OfflineTtsModelConfig` -> `OfflineTtsConfig`.
  * **Native iOS (Swift)**: Swift Package Manager (`Package.swift`, iOS SPM-fixes in `v1.13.6+`) of `.xcframework` (`./build-ios.sh`) met `SherpaOnnxOfflineTtsConfig`.
* **Componentarchitectuur**:
  1. **Model & Config (`*.onnx` of gesplitst `*.encoder.onnx` + `*.decoder.onnx`, `*.onnx.json`)**: Vooraf getrainde stemgewichten die on-demand worden gedownload.
  2. **Tokens (`tokens.txt`)**: Koppelt fonemen aan specifieke uitvoerlagen van het model.
  3. **Lexicon (`lexicon.txt`, optioneel)**: Koppelt woorden rechtstreeks aan fonetische klanken.
  4. **Fonemizer (`espeak-ng-data`)**: Gecompileerde assets die taalspecifieke foneemvertaling op het apparaat uitvoeren.
* **Standaardkoppeling voor 13 talen**: De app stelt automatisch `preferred_voice_id` in tijdens registratie of taalwisselingen, waardoor handmatige keuzemenu-instellingen overbodig zijn. Elf talen gebruiken offline Piper-stemmen; Hebreeuws en Japans gebruiken de Android-systeemstem (`expo-speech`):
  * **Engels (`en`)**: `en_US-ryan-medium` (Piper)
  * **Hebreeuws (`he`)**: `he_IL-hebrew-medium` (Android-systeemstem `he-il-x-heb-local`; het Hebreeuwse Piper-model vereist een fonemizer die Sherpa-ONNX niet bevat)
  * **Arabisch (`ar`)**: `ar_JO-kareem-low` (Piper)
  * **Spaans (`es`)**: `es_ES-carl-medium` (Piper)
  * **Frans (`fr`)**: `fr_FR-siwis-medium` (Piper)
  * **Duits (`de`)**: `de_DE-thorsten-medium` (Piper)
  * **Italiaans (`it`)**: `it_IT-riccardo-medium` (Piper)
  * **Portugees (`pt`)**: `pt_BR-faber-medium` (Piper)
  * **Nederlands (`nl`)**: `nl_NL-alex-medium` (Piper)
  * **Russisch (`ru`)**: `ru_RU-dmitri-medium` (Piper)
  * **Chinees (`zh`)**: `zh_CN-huayan-medium` (Piper)
  * **Japans (`ja`)**: `ja_JP-koko-medium` (Android-systeemstem; er is geen Piper-archief gepubliceerd)
  * **Hindi (`hi`)**: `hi_IN-rohan-medium` (Piper)
* **Zoals geleverd in `apps/mobile`**: De app gebruikt `@siteed/sherpa-onnx.rn@1.3.1` (Sherpa-ONNX-runtime `v1.13.0`) met een `patch-package`-fix voor zijn Kotlin `Tts.kt`. Stemarchieven worden eenmalig gedownload uit de release `tts-models` van `k2-fsa/sherpa-onnx`. Zie `piper_integration.md`, sectie 4, voor de codekaart, geleerde lessen en de testchecklist.
