# Guide d'intégration mobile de Piper TTS (Piper v1.8.0 et Sherpa-ONNX v1.13.8)

Ce guide explique comment intégrer **Piper TTS (`v1.8.0`)** via **`OHF-Voice/piper1-gpl`** et **`Sherpa-ONNX` (`v1.13.8`)** comme solution de synthèse vocale (TTS) 100 % hors ligne et sur appareil sur React Native (Expo SDK 57), Android natif (Kotlin) et iOS natif (Swift).

> **Base de versions (décembre 2026)**
> - **Moteur Piper TTS :** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), publié le 4 septembre 2026 ; PyPI `piper-tts==1.8.0`).
> - **Runtime mobile Sherpa-ONNX :** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), intégrant **`onnxruntime v1.28.2`**. *(Remarque : `sherpa-onnx v2.0.x` a également été introduit en octobre–novembre 2026, tandis que les bindings de l'écosystème mobile ciblent `v1.12.x`–`v1.13.x`.)*
>
> **DressApp tel que publié (décembre 2026) :** `apps/mobile` utilise **`@siteed/sherpa-onnx.rn@1.3.1`**, qui embarque le runtime natif Sherpa-ONNX **`v1.13.0`**, télécharge les archives vocales Piper depuis la release `tts-models` de `k2-fsa/sherpa-onnx` et lit **l'hébreu et le japonais avec la voix système Android** (`expo-speech`). Voir [4. Implémentation mobile publiée](#-4-implémentation-mobile-publiée-dressapp).

---

## 🏛️ Nouveautés de Piper `v1.8.0` et architecture

### Améliorations clés de la `v1.8.0`
1. **Streaming à faible latence pour les modèles scindés (`libpiper`)** :
   - Les modèles peuvent être scindés en un encodeur et un décodeur à l'aide de :
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     Cette commande génère `model.encoder.onnx` et `model.decoder.onnx` (avec prise en charge du décodeur `fp16` et conversion automatique des latents `float16`).
   - Lorsqu'ils sont placés ensemble, `libpiper` (`piper_create`) les détecte automatiquement et exécute un décodage par segments chevauchants adapté au débit mesuré du décodeur, réduisant le **délai jusqu'au premier son à ~0,2 s** au lieu d'attendre la synthèse complète de la phrase.
2. **Améliorations du phonémiseur et validation stricte** :
   - Ajout de **`HebrewPhonemizer`** (gestion des diacritiques/niqqud basée sur Nakdimon) dans `piper.train.infer_torch` et d'un **phonémiseur thaï natif (`TLTK`)**, ainsi qu'une version mise à jour et intégrée de `espeak-ng`.
   - Les types de phonèmes non pris en charge lèvent désormais une exception explicite `ValueError` au lieu de basculer silencieusement vers une sortie `espeak-ng` corrompue.
3. **Inférence multithread ~3× plus rapide (`libpiper`)** :
   - Correction des goulots d'étranglement monothread d'`onnxruntime` dans `libpiper`. L'inférence adapte désormais automatiquement les threads intra-op aux cœurs de performance sur Apple Silicon et à la moitié des threads matériels disponibles ailleurs (plafonnée à 4).
4. **Correctifs C++ et plateformes** :
   - Portage de la CLI C++ de `libpiper`, ajout d'identifiants de locuteur par défaut pour les voix multilocuteurs, correction des plantages d'en-tête WAV sur texte vide et amélioration du packaging DLL pour Windows MSVC/MSYS2.

### Ressources vocales associées
La synthèse vocale sur appareil via Piper + Sherpa-ONNX nécessite les ressources suivantes par voix (hébergées à distance et téléchargées à la demande) :
1. **Fichier modèle (`*.onnx`, ou scindés `*.encoder.onnx` + `*.decoder.onnx`)** : Poids compilés du réseau neuronal VITS.
2. **Fichier de configuration (`*.onnx.json`)** : Métadonnées de la voix, règles phonémiques et identifiants de locuteur.
3. **Fichier de tokens (`tokens.txt`)** : Associe les phonèmes/caractères à des identifiants entiers correspondant aux couches du dictionnaire de sortie du modèle.
4. **Fichier lexique (`lexicon.txt`, facultatif selon le modèle)** : Surcharges mot-à-phonème séparées par des espaces.
5. **Répertoire de données du phonémiseur (`espeak-ng-data`)** : Ressources compilées de langue/phonèmes provenant d'`espeak-ng` (ou règles Nakdimon pour l'hébreu).

#### Exemples de formats

`lexicon.txt` :
```text
a ah
about ah b aw t
dress d r eh s
app ae p
```

`tokens.txt` :
```text
<pad> 0
<bos> 1
<eos> 2
a 3
b 4
ah 5
```

### Matrice des voix par défaut en 13 langues (DressApp)

DressApp associe automatiquement la langue d'interface de l'utilisateur à sa voix par défaut lors de l'inscription et du changement de langue. Onze langues utilisent des voix Piper hors ligne ; l'hébreu et le japonais utilisent la voix système Android (voir [4. Implémentation mobile publiée](#-4-implémentation-mobile-publiée-dressapp)) :

| Code régional | Langue | ID de voix par défaut | Moteur | Remarques |
|---|---|---|---|---|
| `en` | Anglais (`English`) | `en_US-ryan-medium` | Piper (hors ligne) | Prend également en charge `en_US-amy-low` (voix féminine) |
| `he` | Hébreu (`עברית`) | `he_IL-hebrew-medium` | Voix système Android | Lu avec `he-il-x-heb-local` via `expo-speech` ; le modèle Piper hébreu nécessite un phonémiseur que Sherpa-ONNX n'inclut pas |
| `ar` | Arabe (`العربية`) | `ar_JO-kareem-low` | Piper (hors ligne) | Arabe jordanien (`ar_JO`) |
| `es` | Espagnol (`Español`) | `es_ES-carl-medium` | Piper (hors ligne) | Télécharge l'archive `vits-piper-es_ES-davefx-medium` |
| `fr` | Français (`Français`) | `fr_FR-siwis-medium` | Piper (hors ligne) | A remplacé `fr_FR-gilles-low`, qui sonnait mal |
| `de` | Allemand (`Deutsch`) | `de_DE-thorsten-medium` | Piper (hors ligne) | Allemand standard haute clarté |
| `it` | Italien (`Italiano`) | `it_IT-riccardo-medium` | Piper (hors ligne) | Télécharge l'archive `vits-piper-it_IT-riccardo-x_low` |
| `pt` | Portugais (`Português`) | `pt_BR-faber-medium` | Piper (hors ligne) | Portugais brésilien |
| `nl` | Néerlandais (`Nederlands`) | `nl_NL-alex-medium` | Piper (hors ligne) | Télécharge l'archive `vits-piper-nl_NL-alex-medium` |
| `ru` | Russe (`Русский`) | `ru_RU-dmitri-medium` | Piper (hors ligne) | Russe standard |
| `zh` | Chinois (`中文`) | `zh_CN-huayan-medium` | Piper (hors ligne) | Chinois mandarin |
| `ja` | Japonais (`日本語`) | `ja_JP-koko-medium` | Voix système Android | Aucune archive Piper Sherpa-ONNX n'est publiée pour le japonais |
| `hi` | Hindi (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (hors ligne) | Télécharge l'archive `vits-piper-hi_IN-rohan-medium` |

### ⚖️ Limites de licence (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** est distribué sous licence **GPL-3.0**. Lier directement `libpiper` dans un binaire mobile commercial propriétaire déclenche des obligations de copyleft GPL-3.0, sauf s'il est isolé via un processus distinct ou des frontières IPC.
* **`k2-fsa/sherpa-onnx`** est distribué sous licence **Apache-2.0**, ce qui rend son wrapper principal C++/ONNX Runtime Mobile adapté aux applications commerciales. Toutefois, si votre voix dépend de **`espeak-ng-data`** (`espeak-ng` est sous **GPL-3.0**) ou de checkpoints vocaux GPL/CC-BY-NC, vérifiez la licence du phonémiseur ainsi que celle de chaque modèle vocal sur Hugging Face (`rhasspy/piper-voices`) avant toute distribution commerciale.

---

## ⚛️ 1. Audit des bindings React Native / Expo (Expo SDK 57 / RN 0.86.3)

DressApp Mobile (`apps/mobile`) fonctionne sous **Expo SDK `~57.0.20`** avec **React Native `0.86.3`** (Nouvelle Architecture activée). Comme Sherpa-ONNX embarque des binaires natifs C++ / ONNX Runtime, **il ne peut pas s'exécuter dans Expo Go** — toute intégration React Native nécessite **EAS Dev Client / `npx expo prebuild`** (reconstruction du binaire natif).

### Comparatif des wrappers (alignement `v1.13.x`)

| Paquet | Mainteneur | Architecture et plateformes | Alignement `sherpa-onnx` upstream | Statut pour DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | **TurboModule** Nouvelle Architecture RN + **plugin de config Expo** intégré (`iOS`, `Android`) | Figé sur **`v1.12.x`** (ex. `1.12.35`) ; **pas encore passé à `v1.13.x`** | **Candidat principal recommandé** pour le mobile natif dès la sortie de `v1.13.x` (ou utilisable dès aujourd'hui en `v1.12.x` pour les modèles VITS Piper) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Module Expo/RN (`iOS`, `Android`, **Web WASM**), associé à `@siteed/audio-studio` | npm `v1.3.1` embarque les binaires upstream `v1.13.0` | **Adopté par DressApp** (`1.3.1`) ; nécessite le correctif `patch-package` décrit à la section 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Ancien pont RN bare (`iOS`, `Android`) | En retard sur `v1.13.x` (dernière activité en janvier 2026 ; bugs ouverts sur les assets Expo) | **Obsolète / Non recommandé** pour DressApp |

### Modèle Expo SDK 57 (`expo-file-system` + wrapper Sherpa-ONNX)

Téléchargez et extrayez les modèles vocaux à la demande dans `FileSystem.documentDirectory` (n'embarquez jamais de gros checkpoints `.onnx` dans le binaire) :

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

## 🤖 2. Android natif (Kotlin) — `sherpa-onnx v1.13.8`

Les artefacts Android de `k2-fsa/sherpa-onnx` sont distribués via **JitPack** ou sous forme d'archives `.aar` précompilées depuis [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (avec liaison statique optionnelle d'`onnxruntime v1.28.2`).

### Configuration Gradle (JitPack)

Dans `settings.gradle.kts` :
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

Dans `app/build.gradle.kts` :
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### Wrapper Kotlin principal (`kotlin-api/Tts.kt`)

Dans la `v1.13.x`, `OfflineTtsVitsModelConfig` est imbriqué dans `OfflineTtsModelConfig`, qui est transmis à `OfflineTtsConfig`, et `OfflineTts` prend `(assetManager, config)` (`assetManager = null` lors du chargement de modèles téléchargés depuis le système de fichiers comme `context.filesDir`, ou `context.assets` lors du chargement depuis les assets de l'APK) :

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

## 🍏 3. iOS natif (Swift) — `sherpa-onnx v1.13.8`

### Options de distribution
1. **Swift Package Manager (`Package.swift`)** : `k2-fsa/sherpa-onnx` fournit un fichier `Package.swift` à la racine (avec des correctifs de cibles et d'exemples iOS SPM inclus à partir de `v1.13.6+`), permettant une intégration directe via Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)** : Compilez des slices universelles localement depuis macOS et intégrez `sherpa-onnx.xcframework` + `onnxruntime.xcframework` avec un fichier d'en-tête de pontage C. *(Pour l'archivage vers App Store Connect, supprimez les slices simulateur `x86_64` / `arm64-simulator` si vous les intégrez manuellement.)*

### Wrapper Swift principal (`SherpaOnnxOfflineTts`)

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

## 🧩 4. Implémentation mobile publiée (DressApp)

Cette section décrit ce que `apps/mobile` fait réellement aujourd'hui, y compris les problèmes rencontrés lors des tests sur un téléphone Android physique.

### Cartographie du code
| Fichier | Rôle |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Service Singleton : télécharge et extrait les archives Piper, initialise une instance `OfflineTts`, lit, arrête et supprime les voix ; redirige l'hébreu et le japonais vers la voix système Android |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | Bouton **Écouter la réponse** / **Arrêter la lecture** sur les messages de l'assistant |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Banc de test Piper TTS hors ligne** avec une puce par langue (**Moi → Plus → Outils développeur et cache**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | Correctif `patch-package` appliqué à chaque installation (voir ci-dessous) |

### Routage des voix
1. Les ID de voix commençant par `he` ou `ja` sont lus par le moteur système Android via `expo-speech` (`Speech.speak`). L'hébreu utilise la voix `he-il-x-heb-local`, sélectionnée à l'oreille sur un téléphone de test. Si cette voix est absente, l'application se replie sur une voix marquée comme masculine, puis sur une hauteur réduite (`0.8`).
2. Tous les autres ID de voix sont recherchés dans `PIPER_VOICE_ARCHIVES`, téléchargés une seule fois depuis `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (environ 25–64 Mo), extraits dans `documentDirectory/piper-voices/` et lus via une instance `OfflineTts` persistante unique.
3. Si les données vocales hébraïques ou japonaises ne sont pas installées sur le téléphone, l'application affiche une erreur pointant vers **Paramètres Android → Système → Langues → Synthèse vocale**.

### Enseignements tirés (à lire avant de modifier les voix)
* **Pourquoi l'hébreu n'utilise pas Piper.** Le modèle communautaire hébreu (`thewh1teagle/piper-he-noa`) déclare `phoneme_type: "hebrew"` dans son `.onnx.json` : il a été entraîné sur les phonèmes d'un phonémiseur hébreu distinct, et non sur `espeak-ng`. Sherpa-ONNX ne propose que `espeak-ng`, si bien que le modèle recevait une mauvaise entrée et produisait une parole peu intelligible. Seuls les modèles de type de phonème `espeak` peuvent être utilisés en toute sécurité.
* **Les noms d'archives doivent exister.** L'italien et le néerlandais pointaient vers des archives qui n'ont jamais été publiées (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Vérifiez toujours la liste des assets de la release `tts-models` avant d'ajouter une voix.
* **`tokens.txt` exige des fins de ligne LF.** Sherpa-ONNX lit incorrectement la première ligne (le token espace) lorsqu'elle se termine par `\r\n`, enregistre le chiffre `3` deux fois et interrompt l'application avec `Duplicated token 3`. Écrivez `tokens.txt` uniquement avec `\n`.
* **Le wrapper Kotlin de `@siteed/sherpa-onnx.rn@1.3.1` est obsolète.** Sa bibliothèque native est Sherpa-ONNX `v1.13.0`, qui attend `OfflineTtsZipVoiceModelConfig` et `OfflineTtsSupertonicModelConfig` dans `OfflineTtsModelConfig` ; le `Tts.kt` du wrapper ne les contenait pas, provoquant un plantage `ClassNotFoundException` dès le premier appel de synthèse. Le correctif ajoute les deux classes et est appliqué automatiquement par `patch-package` (`postinstall` dans `apps/mobile/package.json`).
* **Version du NDK.** Le build Android utilise `ndkVersion = "27.0.12077973"` dans `apps/mobile/android/build.gradle`. Le NDK `27.1.12297006` ne contenait pas `libc.so`, ce qui faisait échouer l'étape CMake de `react-native-worklets`.
* **Pas d'Expo Go.** L'application nécessite un build Dev Client natif.
* **Effacer les voix supprime toutes les voix téléchargées**, y compris toute voix copiée manuellement pendant les tests.

### Liste de contrôle de test
1. Installez le build de débogage sur un téléphone Android et ouvrez **Moi → Plus → Outils développeur et cache**.
2. Sélectionnez chaque puce de langue et appuyez sur **Tester Piper TTS hors ligne**. Les langues Piper sont téléchargées lors de la première utilisation, utilisez donc le Wi-Fi.
3. Pour l'hébreu et le japonais, vérifiez que les données vocales des Services vocaux Google sont installées.
4. Dans **Styliste**, appuyez sur **Écouter la réponse** sur un message de l'assistant dans chaque langue.

---

## ⚠️ Liste de contrôle d'ingénierie essentielle pour la production

* **Gestion de la mémoire et Singletons** : N'instanciez jamais `OfflineTts` à chaque appel vocal. Le chargement répété de graphes `.onnx` en RAM provoque des arrêts OOM sous Android ou des interruptions Jetsam sous iOS. Encapsulez toujours `OfflineTts` dans une instance Singleton persistante unique.
* **Streaming et lecture à faible latence** : La synthèse VITS standard produit des tableaux PCM de phrase complète ; associez le découpage par limites de phrases aux **modèles scindés de Piper `v1.8.0`** (`encoder.onnx` + `decoder.onnx`) là où `libpiper` est utilisé, réduisant la latence du premier son à ~0,2 s.
* **Liaison AV Foundation (iOS)** : Mappez les échantillons PCM `[Float]` générés et `sampleRate` dans un `AVAudioPCMBuffer` planifié sur un `AVAudioEngine` / `AVAudioPlayerNode` pour une lecture sans coupure.
* **Téléchargements d'assets en arrière-plan** : Récupérez les archives vocales (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) à la demande depuis un CDN ou Hugging Face (`rhasspy/piper-voices`) via des API de téléchargement en arrière-plan (tâches en arrière-plan d'`expo-file-system` ou `react-native-background-downloader`) afin que la mise en veille de l'application par l'OS n'interrompe pas des téléchargements de plusieurs mégaoctets.
* **Fichiers vocaux :** `tokens.txt` doit utiliser des fins de ligne `\n`, et toute URL d'archive doit exister dans la release `tts-models` avant d'être ajoutée à l'application.
* **Accélération matérielle (`v1.13.8`)** : `sherpa-onnx v1.13.8` embarque `onnxruntime v1.28.2` avec une prise en charge étendue des NPU et délégués (dont Qualcomm QNN sur Android et des options CoreML sur Apple Silicon), même si `"cpu"` reste la référence la plus prévisible pour les graphes VITS phonémisés.
