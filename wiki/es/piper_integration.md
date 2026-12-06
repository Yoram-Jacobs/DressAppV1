# Guía de integración móvil de Piper TTS (Piper v1.8.0 y Sherpa-ONNX v1.13.8)

Esta guía documenta cómo integrar **Piper TTS (`v1.8.0`)** mediante **`OHF-Voice/piper1-gpl`** y **`Sherpa-ONNX` (`v1.13.8`)** como una solución de texto a voz (TTS) 100 % sin conexión y en el dispositivo para React Native (Expo SDK 57), Android nativo (Kotlin) e iOS nativo (Swift).

> **Línea base de versiones (diciembre de 2026)**
> - **Motor Piper TTS:** **`v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases), publicado el 4 de septiembre de 2026; PyPI `piper-tts==1.8.0`).
> - **Tiempo de ejecución móvil Sherpa-ONNX:** **`v1.13.8`** ([`k2-fsa/sherpa-onnx`](https://github.com/k2-fsa/sherpa-onnx/releases)), que incluye **`onnxruntime v1.28.2`**. *(Nota: también se lanzó `sherpa-onnx v2.0.x` entre octubre y noviembre de 2026, mientras que los enlaces del ecosistema móvil apuntan a `v1.12.x`–`v1.13.x`.)*
>
> **DressApp tal como se distribuye (diciembre de 2026):** `apps/mobile` utiliza **`@siteed/sherpa-onnx.rn@1.3.1`**, que incluye el tiempo de ejecución nativo de Sherpa-ONNX **`v1.13.0`**, descarga archivos de voz de Piper desde el lanzamiento `tts-models` de `k2-fsa/sherpa-onnx` y reproduce **hebreo y japonés con la voz del sistema Android** (`expo-speech`). Consulta [4. Implementación móvil publicada](#-4-implementación-móvil-publicada-dressapp).

---

## 🏛️ Novedades de Piper `v1.8.0` y arquitectura

### Mejoras clave de `v1.8.0`
1. **Streaming de baja latencia para modelos divididos (`libpiper`)**:
   - Los modelos se pueden dividir en un codificador y un decodificador mediante:
     ```bash
     python3 -m piper.split_voice_for_streaming model.onnx
     ```
     Esto genera `model.encoder.onnx` y `model.decoder.onnx` (incluida compatibilidad con decodificador `fp16` y conversión automática de latentes `float16`).
   - Cuando se colocan juntos, `libpiper` (`piper_create`) los detecta automáticamente y ejecuta una decodificación superpuesta por fragmentos adaptada al rendimiento medido del decodificador, reduciendo el **tiempo hasta el primer audio a ~0.2 s** en lugar de esperar la síntesis de la oración completa.
2. **Mejoras del fonemizador y validación estricta**:
   - Se agregó **`HebrewPhonemizer`** (manejo de diacríticos/niqqud basado en Nakdimon) en `piper.train.infer_torch` y un **fonemizador nativo de tailandés (`TLTK`)**, junto con una versión actualizada e integrada de `espeak-ng`.
   - Los tipos de fonemas no admitidos ahora generan un `ValueError` explícito en lugar de recurrir silenciosamente a una salida corrupta de `espeak-ng`.
3. **Inferencia multihilo ~3× más rápida (`libpiper`)**:
   - Se corrigieron los cuellos de botella de un solo hilo de `onnxruntime` en `libpiper`. La inferencia ahora escala automáticamente los hilos intra-operación a los núcleos de rendimiento en Apple Silicon y a la mitad de los hilos de hardware disponibles en el resto (con un límite máximo de 4).
4. **Correcciones de C++ y plataforma**:
   - Se portó la CLI en C++ de `libpiper`, se agregaron IDs de hablante predeterminados para voces multihablante, se corrigieron bloqueos de encabezado WAV con texto vacío y se mejoró el empaquetado de DLL para Windows MSVC/MSYS2.

### Recursos complementarios de voz
La síntesis de voz en el dispositivo mediante Piper + Sherpa-ONNX requiere los siguientes recursos por voz (alojados de forma remota y descargados bajo demanda):
1. **Archivo de modelo (`*.onnx`, o divididos `*.encoder.onnx` + `*.decoder.onnx`)**: Pesos compilados de la red neuronal VITS.
2. **Archivo de configuración (`*.onnx.json`)**: Metadatos de la voz, reglas de fonemas e IDs de hablante.
3. **Archivo de tokens (`tokens.txt`)**: Mapea fonemas/caracteres a IDs enteros que coinciden con las capas del diccionario de salida del modelo.
4. **Archivo de léxico (`lexicon.txt`, opcional según el modelo)**: Anulaciones de palabra a fonema separadas por espacios.
5. **Directorio de datos del fonemizador (`espeak-ng-data`)**: Recursos compilados de idioma/fonemas de `espeak-ng` (o reglas de Nakdimon para hebreo).

#### Formatos de ejemplo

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

### Matriz de voces predeterminadas para 13 idiomas (DressApp)

DressApp asigna automáticamente el idioma de la interfaz del usuario a su voz predeterminada al registrarse y al cambiar de idioma. Once idiomas utilizan voces Piper sin conexión; hebreo y japonés utilizan la voz del sistema Android (consulta [4. Implementación móvil publicada](#-4-implementación-móvil-publicada-dressapp)):

| Configuración regional | Idioma | ID de voz predeterminado | Motor | Notas |
|---|---|---|---|---|
| `en` | Inglés (`English`) | `en_US-ryan-medium` | Piper (sin conexión) | También admite `en_US-amy-low` (femenina) |
| `he` | Hebreo (`עברית`) | `he_IL-hebrew-medium` | Voz del sistema Android | Se reproduce con `he-il-x-heb-local` mediante `expo-speech`; el modelo Piper de hebreo requiere un fonemizador que Sherpa-ONNX no incluye |
| `ar` | Árabe (`العربية`) | `ar_JO-kareem-low` | Piper (sin conexión) | Árabe jordano (`ar_JO`) |
| `es` | Español (`Español`) | `es_ES-carl-medium` | Piper (sin conexión) | Descarga el archivo `vits-piper-es_ES-davefx-medium` |
| `fr` | Francés (`Français`) | `fr_FR-siwis-medium` | Piper (sin conexión) | Reemplazó a `fr_FR-gilles-low`, que sonaba poco natural |
| `de` | Alemán (`Deutsch`) | `de_DE-thorsten-medium` | Piper (sin conexión) | Alemán estándar de alta claridad |
| `it` | Italiano (`Italiano`) | `it_IT-riccardo-medium` | Piper (sin conexión) | Descarga el archivo `vits-piper-it_IT-riccardo-x_low` |
| `pt` | Portugués (`Português`) | `pt_BR-faber-medium` | Piper (sin conexión) | Portugués brasileño |
| `nl` | Neerlandés (`Nederlands`) | `nl_NL-alex-medium` | Piper (sin conexión) | Descarga el archivo `vits-piper-nl_NL-alex-medium` |
| `ru` | Ruso (`Русский`) | `ru_RU-dmitri-medium` | Piper (sin conexión) | Ruso estándar |
| `zh` | Chino (`中文`) | `zh_CN-huayan-medium` | Piper (sin conexión) | Chino mandarín |
| `ja` | Japonés (`日本語`) | `ja_JP-koko-medium` | Voz del sistema Android | No hay ningún archivo Piper de Sherpa-ONNX publicado para japonés |
| `hi` | Hindi (`हिन्दी`) | `hi_IN-rohan-medium` | Piper (sin conexión) | Descarga el archivo `vits-piper-hi_IN-rohan-medium` |

### ⚖️ Límites de licencia (App Store / Play Store)
* **`OHF-Voice/piper1-gpl` (`piper-tts` / `libpiper`)** tiene licencia **GPL-3.0**. Enlazar `libpiper` directamente dentro de un binario móvil comercial de código cerrado activa obligaciones de copyleft GPL-3.0, a menos que se aísle mediante un proceso separado o límites de IPC.
* **`k2-fsa/sherpa-onnx`** tiene licencia **Apache-2.0**, lo que hace que su contenedor principal en C++/ONNX Runtime Mobile sea apto para aplicaciones comerciales. Sin embargo, si la voz depende de **`espeak-ng-data`** (`espeak-ng` tiene licencia **GPL-3.0**) o de checkpoints de voz GPL/CC-BY-NC, verifica tanto la licencia del fonemizador como la de cada modelo de voz individual en Hugging Face (`rhasspy/piper-voices`) antes de su distribución comercial.

---

## ⚛️ 1. Auditoría de enlaces para React Native / Expo (Expo SDK 57 / RN 0.86.3)

DressApp Mobile (`apps/mobile`) ejecuta **Expo SDK `~57.0.20`** con **React Native `0.86.3`** (Nueva Arquitectura habilitada). Debido a que Sherpa-ONNX incluye binarios nativos de C++ / ONNX Runtime, **no puede ejecutarse dentro de Expo Go**; cualquier integración en React Native requiere **EAS Dev Client / `npx expo prebuild`** (recompilación del binario nativo).

### Comparación de contenedores (alineación con `v1.13.x`)

| Paquete | Responsable de mantenimiento | Arquitectura y plataformas | Alineación con `sherpa-onnx` upstream | Estado para DressApp |
|---|---|---|---|---|
| **`react-native-sherpa-onnx`** | `XDcobra` | **TurboModule** de la Nueva Arquitectura de RN + **plugin de configuración de Expo** integrado (`iOS`, `Android`) | Fijado en **`v1.12.x`** (p. ej., `1.12.35`); **aún no actualizado a `v1.13.x`** | **Candidato principal recomendado** para móvil nativo una vez que llegue `v1.13.x` (o utilizable hoy en `v1.12.x` para modelos VITS de Piper) |
| **`@siteed/sherpa-onnx.rn`** | `deeeed` (`audiolab`) | Módulo Expo/RN (`iOS`, `Android`, **Web WASM**), se combina con `@siteed/audio-studio` | `v1.3.1` en npm incluye los binarios `v1.13.0` upstream | **Adoptado por DressApp** (`1.3.1`); requiere la corrección con `patch-package` descrita en la sección 4 |
| **`react-native-sherpa-onnx-offline-tts`** | `kislay99` | Puente RN bare heredado (`iOS`, `Android`) | Rezagado respecto a `v1.13.x` (última actividad en enero de 2026; errores abiertos de recursos en Expo) | **Obsoleto / No recomendado** para DressApp |

### Patrón para Expo SDK 57 (`expo-file-system` + contenedor Sherpa-ONNX)

Descarga y extrae los modelos de voz bajo demanda en `FileSystem.documentDirectory` (nunca empaquetes checkpoints `.onnx` grandes dentro del binario):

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

## 🤖 2. Android nativo (Kotlin) — `sherpa-onnx v1.13.8`

Los artefactos de Android de `k2-fsa/sherpa-onnx` se distribuyen mediante **JitPack** o archivos `.aar` precompilados desde [GitHub Releases](https://github.com/k2-fsa/sherpa-onnx/releases) (con enlazado estático opcional de `onnxruntime v1.28.2`).

### Configuración de Gradle (JitPack)

En `settings.gradle.kts`:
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

En `app/build.gradle.kts`:
```kotlin
dependencies {
    implementation("com.github.k2-fsa:sherpa-onnx:v1.13.8")
}
```

### Contenedor principal en Kotlin (`kotlin-api/Tts.kt`)

En `v1.13.x`, `OfflineTtsVitsModelConfig` está anidado dentro de `OfflineTtsModelConfig`, el cual se pasa a `OfflineTtsConfig`, y `OfflineTts` recibe `(assetManager, config)` (`assetManager = null` al cargar modelos descargados desde rutas del sistema de archivos como `context.filesDir`, o `context.assets` al cargar desde recursos del APK):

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

## 🍏 3. iOS nativo (Swift) — `sherpa-onnx v1.13.8`

### Opciones de distribución
1. **Swift Package Manager (`Package.swift`)**: `k2-fsa/sherpa-onnx` incluye un archivo `Package.swift` en la raíz (con correcciones de targets/ejemplos para iOS mediante SPM incluidas en `v1.13.6+`), lo que permite la integración directa desde Xcode -> *Add Package Dependencies* (`https://github.com/k2-fsa/sherpa-onnx`).
2. **XCFramework (`./build-ios.sh`)**: Compila slices universales localmente desde macOS e integra `sherpa-onnx.xcframework` + `onnxruntime.xcframework` con un archivo de encabezado puente en C. *(Para archivar en App Store Connect, elimina los slices de simulador `x86_64` / `arm64-simulator` si los integras manualmente).*

### Contenedor principal en Swift (`SherpaOnnxOfflineTts`)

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

## 🧩 4. Implementación móvil publicada (DressApp)

Esta sección documenta lo que `apps/mobile` hace realmente hoy, incluidos los problemas encontrados durante las pruebas en un teléfono Android físico.

### Mapa de código
| Archivo | Rol |
|---|---|
| `apps/mobile/src/services/piperTts.ts` | Servicio Singleton: descarga y extrae archivos de Piper, inicializa una instancia de `OfflineTts`, habla, detiene y borra voces; enruta hebreo y japonés a la voz del sistema Android |
| `apps/mobile/src/components/stylist/StylistChatView.tsx` | Botón **Reproducir respuesta** / **Detener voz** en los mensajes del asistente |
| `apps/mobile/src/components/profile/DeveloperPanel.tsx` | **Banco de pruebas de Piper TTS sin conexión** con un chip por idioma (**Yo → Más → Herramientas de desarrollador y caché**) |
| `apps/mobile/patches/@siteed+sherpa-onnx.rn+1.3.1.patch` | Corrección de `patch-package` aplicada en cada instalación (ver más abajo) |

### Enrutamiento de voces
1. Los ID de voz que comienzan por `he` o `ja` se reproducen con el motor del sistema Android mediante `expo-speech` (`Speech.speak`). El hebreo usa la voz `he-il-x-heb-local`, seleccionada de oído en un teléfono de prueba. Si esa voz falta, la app recurre a una voz etiquetada como masculina y luego a un tono más grave (`0.8`).
2. Cualquier otro ID de voz se busca en `PIPER_VOICE_ARCHIVES`, se descarga una sola vez desde `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/` (unos 25–64 MB), se extrae en `documentDirectory/piper-voices/` y se reproduce mediante una única instancia persistente de `OfflineTts`.
3. Si los datos de voz en hebreo o japonés no están instalados en el teléfono, la app muestra un error que dirige a **Ajustes de Android → Sistema → Idiomas → Salida de texto a voz**.

### Lecciones aprendidas (leer antes de cambiar voces)
* **Por qué el hebreo no usa Piper.** El modelo comunitario de hebreo (`thewh1teagle/piper-he-noa`) declara `phoneme_type: "hebrew"` en su `.onnx.json`: fue entrenado con fonemas de un fonemizador de hebreo independiente, no con `espeak-ng`. Sherpa-ONNX solo ofrece `espeak-ng`, por lo que el modelo recibía la entrada incorrecta y producía un habla poco clara. Solo es seguro usar modelos con tipo de fonema `espeak`.
* **Los nombres de archivo deben existir.** Italiano y neerlandés apuntaban a archivos que nunca se publicaron (`riccardo_fasol-x_low`, `nl_NL-mls-medium`). Verifica siempre la lista de recursos del lanzamiento `tts-models` antes de agregar una voz.
* **`tokens.txt` necesita saltos de línea LF.** Sherpa-ONNX lee mal la primera línea (el token de espacio) cuando termina en `\r\n`, registra el dígito `3` dos veces y aborta la app con `Duplicated token 3`. Escribe `tokens.txt` únicamente con `\n`.
* **El contenedor Kotlin de `@siteed/sherpa-onnx.rn@1.3.1` está desactualizado.** Su biblioteca nativa es Sherpa-ONNX `v1.13.0`, que espera `OfflineTtsZipVoiceModelConfig` y `OfflineTtsSupertonicModelConfig` en `OfflineTtsModelConfig`; el `Tts.kt` del contenedor carecía de ambos, por lo que la primera llamada de síntesis fallaba con `ClassNotFoundException`. El parche agrega ambas clases y se aplica automáticamente mediante `patch-package` (`postinstall` en `apps/mobile/package.json`).
* **Versión del NDK.** La compilación de Android usa `ndkVersion = "27.0.12077973"` en `apps/mobile/android/build.gradle`. Al NDK `27.1.12297006` le faltaba `libc.so`, lo que rompía el paso de CMake de `react-native-worklets`.
* **Sin Expo Go.** La app requiere una compilación nativa de Dev Client.
* **Borrar voces elimina todas las voces descargadas**, incluida cualquier voz copiada manualmente durante las pruebas.

### Lista de verificación de pruebas
1. Instala la compilación de depuración en un teléfono Android y abre **Yo → Más → Herramientas de desarrollador y caché**.
2. Elige cada chip de idioma y toca **Probar Piper TTS sin conexión**. Los idiomas de Piper se descargan en el primer uso, así que usa Wi-Fi.
3. Para hebreo y japonés, confirma que los datos de voz de Servicios de voz de Google estén instalados.
4. En **Estilista**, toca **Reproducir respuesta** en un mensaje del asistente en cada idioma.

---

## ⚠️ Lista de verificación de ingeniería esencial para producción

* **Gestión de memoria y Singletons**: Nunca instancies `OfflineTts` por cada llamada de voz. Cargar grafos `.onnx` en la RAM repetidamente provoca cierres por falta de memoria (OOM) en Android o terminaciones de Jetsam en iOS. Envuelve siempre `OfflineTts` en una única instancia Singleton persistente.
* **Streaming y reproducción de baja latencia**: La síntesis VITS estándar genera arreglos PCM de oración completa; combina la fragmentación por límites de oración con **modelos divididos de Piper `v1.8.0`** (`encoder.onnx` + `decoder.onnx`) donde se utilice `libpiper`, reduciendo la latencia hasta el primer audio a ~0.2 s.
* **Enlace con AV Foundation (iOS)**: Asigna las muestras PCM `[Float]` generadas y el `sampleRate` a un `AVAudioPCMBuffer` programado en un `AVAudioEngine` / `AVAudioPlayerNode` para lograr una reproducción sin pausas.
* **Descarga de recursos en segundo plano**: Obtén los archivos de voz (`.onnx`, `.onnx.json`, `tokens.txt`, `espeak-ng-data`) bajo demanda desde una CDN o Hugging Face (`rhasspy/piper-voices`) usando APIs de descarga en segundo plano (tareas en segundo plano de `expo-file-system` o `react-native-background-downloader`) para que la suspensión de la app por el sistema operativo no interrumpa descargas de varios megabytes.
* **Archivos de voz:** `tokens.txt` debe usar saltos de línea `\n`, y cualquier URL de archivo debe existir en el lanzamiento `tts-models` antes de agregarse a la app.
* **Aceleración por hardware (`v1.13.8`)**: `sherpa-onnx v1.13.8` incluye `onnxruntime v1.28.2` con soporte ampliado de NPU y delegados (incluidos Qualcomm QNN en Android y opciones de CoreML en Apple Silicon), aunque `"cpu"` sigue siendo la línea base más predecible para grafos fonemizados VITS.
