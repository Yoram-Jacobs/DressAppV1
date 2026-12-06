# Architecture audio et vocale de DressApp : analyse approfondie STT et TTS

Ce document présente une analyse technique détaillée, une étude architecturale et un guide utilisateur pour les sous-systèmes Speech-to-Text (STT) et Text-to-Speech (TTS) de l'écosystème DressApp. Il couvre aussi bien les pipelines d'IA multimodale côté serveur que les solutions de repli vocales locales sur client web et mobile.

---

## 1. Résumé exécutif et proposition de valeur

### Vue d'ensemble
DressApp intègre un système audio à deux niveaux et à haute résilience conçu pour offrir une boucle de conversation immersive et mains libres avec le Styliste Virtuel IA. Le système prend en charge la voix bidirectionnelle complète :
* **Speech-to-Text (STT)** : Transcrit les commandes vocales de l'utilisateur pour guider les requêtes dans le dressing, la création de tenues et les conseils de style. Le système bascule automatiquement entre un conteneur sidecar Gemma4 sur site et le point de terminaison multimodal natif Gemini 3.5 Flash-Lite de Google.
* **Text-to-Speech (TTS)** : Synthétise les conseils vestimentaires du Styliste Virtuel en un audio parlé de haute qualité. Il s'appuie sur les capacités natives de génération audio de Gemini côté serveur, avec repli automatique vers la synthèse Web Speech côté client et des moteurs Piper TTS hors ligne sur appareil pour les environnements mobiles.

### Flux architectural

```mermaid
graph TD
    User([Utilisateur]) -->|Entrée vocale| FE[Frontend React]
    
    subgraph Côté client - Navigateur et mobile
        FE -->|1. Web Speech API STT| LocalSTT[Reconnaissance vocale locale]
        FE -->|2. Enregistrement micro| WebM[Blob audio : audio/webm]
        LocalSTT -->|Transcription texte| TextQuery[Champ de saisie texte]
    end

    WebM -->|POST /api/v1/stylist| API[Passerelle FastAPI]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph Services backend
        API --> STT[Service STT : EyesSTTService]
        STT -->|Vérifier surcharge| Provider{Fournisseur}
        Provider -->|Gemma| Gemma[Conteneur sidecar Gemma4]
        Provider -->|Gemini| GeminiSTT[Gemini 3.5 Flash-Lite multimodal]
        Gemma -->|Repli| GeminiSTT
        
        API --> Brain[Service Stylist Brain]
        Brain -->|Réponse texte| TTS[Service TTS : GeminiTTSService]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS[Gemini Flash TTS]
    end

    GeminiTTS -->|Octets audio bruts| TTS
    TTS -->|Encodé en Base64| API
    API -->|Réponse JSON : tts_audio_base64| FE
    
    FE -->|Décoder et lire| Playback[Audio HTML / Lecteur de forme d'onde]
    FE -->|Repli sans audio serveur| LocalTTS[Web Speech API : speechSynthesis]
```

### Proposition de valeur pour l'utilisateur
* **Interaction fluide** : Vous pouvez décrire vos hésitations stylistiques, interroger les articles de votre dressing et demander des associations de tenues entièrement les mains libres.
* **Faible latence et réactivité** : La reconnaissance vocale en temps réel côté client fournit un retour visuel instantané de la transcription pendant que vous parlez.
* **Robustesse tolérante aux pannes** : Si le modèle dédié Gemma4 échoue, le système bascule automatiquement sur Gemini 3.5 Flash-Lite. Si la génération vocale côté serveur échoue, le navigateur synthétise immédiatement le texte localement via la Web Speech API.
* **Confidentialité et fonctionnement hors ligne** : Le modèle d'intégration Piper/Sherpa-ONNX garantit que les applications mobiles clientes peuvent exécuter la génération vocale entièrement sur appareil, économisant la bande passante serveur et protégeant la confidentialité des utilisateurs.

---

## 2. Manuel utilisateur complet

### Topologie de l'interface visuelle (Panneau de discussion du Styliste)

```text
+---------------------------------------------------------+
| [<-] Styliste IA                     [Sessions]     [ ] |
+---------------------------------------------------------+
|                                                         |
|  (IA) Voici une proposition de tenue élégante...        |
|      [================== Lecteur de forme d'onde ====]  |
|                                                         |
|  (Vous) « Quelles chaussures vont bien avec ces         |
|          baskets vertes ? »                             |
|                                                         |
|  (IA) Je vous suggère un chino beige.                   |
|      +-------------------------------------------+      |
|      | [Haut-parleur] Écouter la réponse         |      |
|      |                (השמע תשובה)               |      |
|      +-------------------------------------------+      |
|                                                         |
+---------------------------------------------------------+
| [📷] [🎤 Maintenir/Appuyer] [ Écrivez votre msg...  ] [>]|
+---------------------------------------------------------+
```

### Parcours des modes et flux de travail

#### 1. Mode requête vocale (Entrée Speech-to-Text)
* **Démarrer l'enregistrement** : Appuyez sur le bouton microphone (`[🎤]`) dans la barre de saisie du styliste.
* **STT du navigateur (principal)** : Sur les navigateurs compatibles (ex. Chrome, Safari), le système demande les autorisations microphone et invoque `window.SpeechRecognition`. Les transcriptions intermédiaires s'affichent en temps réel dans la barre de saisie.
* **Enregistrement / Repli (alternatif)** : Sur les navigateurs dépourvus d'API de reconnaissance vocale (ex. Firefox Desktop), l'interface bascule sur l'enregistrement de segments audio WebM bruts via `MediaRecorder`.
* **Envoi** : Dès que la parole s'arrête, la requête texte est automatiquement renseignée et envoyée. Si l'enregistrement de repli a été utilisé, le binaire audio est empaqueté dans un `MultipartForm` sous `voice_audio` et analysé côté backend.

#### 2. Mode réponse vocale (Sortie Text-to-Speech)
* **Lecture automatique** : Une fois que le Styliste IA a traité votre demande, la réponse est lue automatiquement si un audio serveur est généré.
* **Réécoute manuelle** : Chaque carte de message de l'IA comporte un bouton dynamique intitulé **Écouter la réponse** (ou ses variantes localisées comme **השמע תשובה**). Sur le web, un clic dessus rediffuse l'audio synthétisé ; dans l'application mobile, il lit la réponse sur l'appareil (voix Piper hors ligne, ou la voix système Android pour l'hébreu et le japonais).
* **Arrêt rapide** : Cliquer sur le bouton pendant la lecture interrompt immédiatement le flux audio.

### Gestion des erreurs et retours utilisateur
* **Autorisations microphone refusées** : Le frontend intercepte les erreurs d'autorisation et affiche une notification toast vous invitant à activer l'accès au microphone dans les réglages du navigateur.
* **Solutions de repli sur navigateur non pris en charge** : Si le navigateur ne dispose pas de reconnaissance vocale native, l'interface bascule sans risque vers la saisie texte standard.
* **Silence Text-to-Speech** : En cas d'échec de la synthèse vocale, une trace d'erreur est consignée dans la console et l'interface réinitialise le bouton vocal à l'état inactif afin d'éviter tout blocage du bouton.

---

## 3. Analyse technique approfondie de la pile et des capacités

### Orchestration centrale et IA/Logique

#### Speech-to-Text à deux niveaux (`stt_service.py`)
L'orchestrateur backend utilise `EyesSTTService` pour mettre en œuvre un système de transcription à double voie résilient :
1. **Voie conteneur dédié (Gemma4)** : Lorsque `EYES_PROVIDER=gemma` est actif, le service soumet une requête `POST` avec le fichier audio vers l'espace du conteneur Gemma4 (`EYES_GEMMA_SPACE_URL`).
2. **Voie multimodale native (Gemini 3.5 Flash-Lite)** : Si le conteneur Gemma échoue ou est contourné, `GeminiSTTService` prend le relais. Les octets audio sont convertis en objet multimodal intégré et traités directement par Gemini :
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

#### TTS multimodal côté serveur (`tts_service.py`)
Plutôt que de dépendre d'API audio cloud tierces, DressApp exploite la synthèse vocale native de **Gemini Flash TTS** (`gemini-3.8-flash-tts`) :
* **Configuration du modèle audio** : La requête demande explicitement à Gemini de répondre au format audio :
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
* **Extraction de la charge utile** : Le backend extrait les octets audio retournés depuis les parties `inline_data.data` du candidat, les encode en base64 et les renvoie au frontend.

---

### Pipelines de données et de contexte

#### Pipeline API backend (`logic.py`)
Lorsqu'une requête destinée au styliste atteint le backend :
1. `logic.py` vérifie si `voice_audio` est fourni. Le cas échéant, il appelle `stt_service.transcribe` pour convertir l'audio en transcription textuelle.
2. La transcription est traitée par le Stylist Brain afin de générer une recommandation contextuelle.
3. Le texte généré est transmis à `tts_service.speak_to_bytes` avec la voix préférée de l'utilisateur.
4. Les octets générés sont convertis en base64 et retournés dans `tts_audio_base64`.
5. Chaque étape journalise sa latence (`whisper_ms`, `stylist_brain_ms`, `tts_ms`) pour surveiller les performances.

---

### Architecture frontend et client

#### Wrapper Web Speech API (`speech.js`)
* **Correspondance BCP-47** : Le frontend convertit les codes de langue locaux à 2 lettres vers leurs équivalents BCP-47 complets (ex. `he` -> `he-IL`, `ar` -> `ar-SA`) afin de récupérer les bonnes voix régionales de synthèse vocale.
* **Garantie de chargement des voix** : Chrome et Safari chargent les voix natives du système de manière asynchrone. Le frontend prépare les voix via un écouteur encapsulé dans une promesse sur l'événement `voiceschanged` :
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **Hiérarchie de sélection vocale** : Si la voix régionale exacte est absente, le système se replie sur le préfixe de langue parent ou le code de langue nu avant d'utiliser l'anglais standard par défaut.

#### Repli TTS local
Si le backend ne renvoie pas `tts_audio_base64` (ou s'il est nul), le frontend utilise le moteur de synthèse vocale natif du navigateur client :
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### Architecture Piper TTS hors ligne sur appareil (environnements mobiles clients)
Pour les plateformes mobiles (Expo / React Native, Android natif et iOS natif) devant contourner les serveurs pour fonctionner hors ligne :
* **Base moteur et runtime** : Cible **Piper TTS `v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)) et **Sherpa-ONNX `v1.13.8`** (`k2-fsa/sherpa-onnx`, embarquant `onnxruntime v1.28.2`).
* **Capacités de Piper `v1.8.0`** : Prend en charge le streaming sur modèles scindés (`model.encoder.onnx` + `model.decoder.onnx` avec ~0,2 s de délai jusqu'au premier son dans `libpiper`), `HebrewPhonemizer` (diacritiques/niqqud basés sur Nakdimon), le thaï natif (`TLTK`), une validation stricte des phonèmes par `ValueError` et une exécution multithread `onnxruntime` ~3× plus rapide.
* **Bindings mobiles Sherpa-ONNX `v1.13.8`** :
  * **React Native / Expo (SDK 57, RN 0.86.3)** : Nécessite **EAS Dev Client / `npx expo prebuild`** (pas Expo Go). Candidat TurboModule principal `react-native-sherpa-onnx` (`XDcobra`, inclut le plugin de config Expo, actuellement figé sur `v1.12.x`), ou alternative multiplateforme `@siteed/sherpa-onnx.rn` (`v1.3.1`, iOS/Android/Web WASM).
  * **Android natif (Kotlin)** : JitPack `com.github.k2-fsa:sherpa-onnx:v1.13.8` avec `OfflineTtsVitsModelConfig` imbriqué dans `OfflineTtsModelConfig` -> `OfflineTtsConfig`.
  * **iOS natif (Swift)** : Swift Package Manager (`Package.swift`, correctifs SPM iOS dans `v1.13.6+`) ou `.xcframework` (`./build-ios.sh`) utilisant `SherpaOnnxOfflineTtsConfig`.
* **Architecture des composants** :
  1. **Modèle et configuration (`*.onnx` ou scindés `*.encoder.onnx` + `*.decoder.onnx`, `*.onnx.json`)** : Poids vocaux pré-entraînés téléchargés à la demande.
  2. **Tokens (`tokens.txt`)** : Associe les phonèmes à des couches de sortie spécifiques du modèle.
  3. **Lexique (`lexicon.txt`, facultatif)** : Associe directement les mots aux sons phonétiques.
  4. **Phonémiseur (`espeak-ng-data`)** : Ressources compilées exécutant la traduction phonémique spécifique à la langue sur l'appareil.
* **Correspondance par défaut en 13 langues** : L'application définit automatiquement `preferred_voice_id` lors de l'inscription ou du changement de langue, évitant toute configuration manuelle par liste déroulante. Onze langues utilisent des voix Piper hors ligne ; l'hébreu et le japonais utilisent la voix système Android (`expo-speech`) :
  * **Anglais (`en`)** : `en_US-ryan-medium` (Piper)
  * **Hébreu (`he`)** : `he_IL-hebrew-medium` (voix système Android `he-il-x-heb-local` ; le modèle Piper hébreu nécessite un phonémiseur que Sherpa-ONNX n'inclut pas)
  * **Arabe (`ar`)** : `ar_JO-kareem-low` (Piper)
  * **Espagnol (`es`)** : `es_ES-carl-medium` (Piper)
  * **Français (`fr`)** : `fr_FR-siwis-medium` (Piper)
  * **Allemand (`de`)** : `de_DE-thorsten-medium` (Piper)
  * **Italien (`it`)** : `it_IT-riccardo-medium` (Piper)
  * **Portugais (`pt`)** : `pt_BR-faber-medium` (Piper)
  * **Néerlandais (`nl`)** : `nl_NL-alex-medium` (Piper)
  * **Russe (`ru`)** : `ru_RU-dmitri-medium` (Piper)
  * **Chinois (`zh`)** : `zh_CN-huayan-medium` (Piper)
  * **Japonais (`ja`)** : `ja_JP-koko-medium` (voix système Android ; aucune archive Piper n'est publiée)
  * **Hindi (`hi`)** : `hi_IN-rohan-medium` (Piper)
* **Tel que publié dans `apps/mobile`** : L'application utilise `@siteed/sherpa-onnx.rn@1.3.1` (runtime Sherpa-ONNX `v1.13.0`) avec un correctif `patch-package` pour son `Tts.kt` Kotlin. Les archives vocales sont téléchargées une seule fois depuis la release `tts-models` de `k2-fsa/sherpa-onnx`. Voir `piper_integration.md`, section 4, pour la cartographie du code, les enseignements tirés et la liste de contrôle de test.
