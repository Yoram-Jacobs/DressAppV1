# Arquitectura de audio y voz de DressApp: análisis profundo de STT y TTS

Este documento ofrece un desglose técnico completo, análisis arquitectónico y guía de usuario para los subsistemas de voz a texto (STT) y texto a voz (TTS) dentro del ecosistema DressApp. Detalla tanto las canalizaciones de IA multimodal del lado del servidor como los mecanismos locales de respaldo de voz en clientes web y móviles.

---

## 1. Resumen ejecutivo y propuesta de valor

### Descripción general de alto nivel
DressApp integra un sistema de audio de doble nivel y alta resiliencia diseñado para ofrecer un ciclo de conversación inmersivo y manos libres con el Estilista Virtual IA. El sistema admite voz bidireccional completa:
* **Voz a texto (STT)**: Transcribe los comandos de voz del usuario para guiar consultas del armario, creación de conjuntos y consejos de estilo. Enruta automáticamente entre un contenedor sidecar local de Gemma4 y el endpoint multimodal nativo Gemini 3.5 Flash-Lite de Google.
* **Texto a voz (TTS)**: Sintetiza los consejos de vestimenta del Estilista Virtual en audio hablado de alta calidad. Aprovecha las capacidades nativas de generación de audio de Gemini en el servidor, con síntesis automática mediante Web Speech en el cliente y motores locales Piper TTS sin conexión para entornos móviles.

### Flujo arquitectónico

```mermaid
graph TD
    User([Usuario]) -->|Entrada de voz| FE[Frontend en React]
    
    subgraph Lado del cliente - Navegador y móvil
        FE -->|1. Web Speech API STT| LocalSTT[Reconocimiento de voz local]
        FE -->|2. Grabación de micrófono| WebM[Blob de audio: audio/webm]
        LocalSTT -->|Transcripción de texto| TextQuery[Campo de entrada de texto]
    end

    WebM -->|POST /api/v1/stylist| API[Puerta de enlace FastAPI]
    TextQuery -->|POST /api/v1/stylist| API

    subgraph Servicios de backend
        API --> STT[Servicio STT: EyesSTTService]
        STT -->|Verificar anulación| Provider{Proveedor}
        Provider -->|Gemma| Gemma[Contenedor sidecar Gemma4]
        Provider -->|Gemini| GeminiSTT[Gemini 3.5 Flash-Lite multimodal]
        Gemma -->|Respaldo| GeminiSTT
        
        API --> Brain[Servicio Stylist Brain]
        Brain -->|Respuesta de texto| TTS[Servicio TTS: GeminiTTSService]
        TTS -->|gemini-3.8-flash-tts response_modalities: AUDIO| GeminiTTS[Gemini Flash TTS]
    end

    GeminiTTS -->|Bytes de audio sin procesar| TTS
    TTS -->|Codificado en Base64| API
    API -->|Respuesta JSON: tts_audio_base64| FE
    
    FE -->|Decodificar y reproducir| Playback[Audio HTML / Reproductor de onda]
    FE -->|Respaldo sin audio del servidor| LocalTTS[Web Speech API: speechSynthesis]
```

### Propuesta de valor para el usuario
* **Interacción sin fricciones**: Los usuarios pueden describir dilemas de estilo, consultar prendas del armario y solicitar combinaciones de conjuntos completamente manos libres.
* **Baja latencia y alta fluidez**: El reconocimiento de voz en tiempo real del lado del cliente proporciona retroalimentación visual instantánea de la transcripción mientras el usuario habla.
* **Robustez a prueba de fallos**: Si el modelo dedicado Gemma4 falla, el sistema recurre automáticamente a Gemini 3.5 Flash-Lite. Si falla la generación de voz en el servidor, el navegador sintetiza el texto localmente de inmediato mediante la Web Speech API.
* **Privacidad y capacidades sin conexión**: El patrón de integración de Piper/Sherpa-ONNX garantiza que las aplicaciones cliente móviles puedan ejecutar la generación de voz íntegramente en el dispositivo, ahorrando ancho de banda del servidor y protegiendo la privacidad del usuario.

---

## 2. Manual completo de usuario

### Topología de la interfaz visual (Panel de chat del Estilista)

```text
+---------------------------------------------------------+
| [<-] Estilista IA                    [Sesiones]     [ ] |
+---------------------------------------------------------+
|                                                         |
|  (IA) Aquí tienes una recomendación elegante...         |
|      [================== Reproductor de onda ========]  |
|                                                         |
|  (Usuario) "¿Qué zapatos combinan con estos tenis       |
|             verdes?"                                    |
|                                                         |
|  (IA) Te sugiero combinarlos con chinos beige.          |
|      +-------------------------------------------+      |
|      | [Altavoz] Reproducir respuesta            |      |
|      |           (השמע תשובה)                    |      |
|      +-------------------------------------------+      |
|                                                         |
+---------------------------------------------------------+
| [📷] [🎤 Mantén/Toca] [ Escribe tu mensaje...       ] [>]|
+---------------------------------------------------------+
```

### Recorridos por modos y flujos de trabajo

#### 1. Modo de consulta por voz (Entrada de voz a texto)
* **Iniciar grabación**: El usuario toca el botón del micrófono (`[🎤]`) en la barra de entrada del estilista.
* **STT del navegador (principal)**: En navegadores compatibles (p. ej., Chrome, Safari), el sistema solicita permisos de micrófono e invoca `window.SpeechRecognition`. Las transcripciones provisionales aparecen en la barra de entrada en tiempo real.
* **Grabación/Respaldo (alternativo)**: En navegadores que carecen de APIs de reconocimiento de voz (p. ej., Firefox Desktop), la interfaz recurre a grabar fragmentos de audio WebM sin procesar mediante `MediaRecorder`.
* **Envío**: Una vez que finaliza el habla, la consulta de texto se rellena y se envía automáticamente. Si se utilizó la grabación de respaldo, el binario de audio se empaqueta en un `MultipartForm` bajo `voice_audio` y se analiza en el backend.

#### 2. Modo de respuesta hablada (Salida de texto a voz)
* **Reproducción automática**: Después de que el Estilista IA procesa una solicitud, la respuesta se reproduce automáticamente si se genera audio en el servidor.
* **Repetición manual**: Cada tarjeta de mensaje de la IA contiene un botón dinámico etiquetado **Reproducir respuesta** (o variantes localizadas como **השמע תשובה**). En la web, al hacer clic se transmite de nuevo el audio sintetizado; en la app móvil, reproduce la respuesta en el dispositivo (voz Piper sin conexión, o la voz del sistema Android para hebreo y japonés).
* **Detener reproducción**: Hacer clic en el botón mientras el audio se está reproduciendo cancela de inmediato la transmisión de audio.

### Manejo de errores y retroalimentación al usuario
* **Permisos de micrófono denegados**: El frontend captura los errores de permisos y muestra una notificación toast indicando al usuario que habilite el acceso al micrófono en la configuración del navegador.
* **Respaldos para navegadores no compatibles**: Si el navegador carece de reconocimiento nativo, la interfaz recurre de manera segura a las entradas de texto estándar.
* **Silencio en texto a voz**: Si falla la síntesis de voz, se registra una traza del fallo en la consola y la interfaz restablece el botón de voz al estado inactivo para evitar bloqueos en el botón.

---

## 3. Análisis profundo de la pila tecnológica y capacidades

### Orquestación central e IA/Lógica

#### Voz a texto de doble nivel (`stt_service.py`)
El orquestador de backend utiliza `EyesSTTService` para implementar un sistema robusto de transcripción de doble ruta tolerante a fallos:
1. **Ruta de contenedor dedicado (Gemma4)**: Cuando `EYES_PROVIDER=gemma` está activo, el servicio envía una solicitud `POST` con el archivo de audio al espacio del contenedor Gemma4 (`EYES_GEMMA_SPACE_URL`).
2. **Ruta multimodal nativa (Gemini 3.5 Flash-Lite)**: Si el contenedor Gemma falla o se omite, `GeminiSTTService` toma el control. Los bytes de audio se convierten en un objeto multimodal en línea y son procesados directamente por Gemini:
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

#### TTS multimodal en el servidor (`tts_service.py`)
En lugar de depender de APIs de audio en la nube de terceros, DressApp utiliza la síntesis de voz nativa de **Gemini Flash TTS** (`gemini-3.8-flash-tts`):
* **Configuración del modelo de audio**: La solicitud pide explícitamente a Gemini que responda en formato de audio:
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
* **Extracción de la carga útil**: El backend extrae los bytes de audio devueltos de las partes `inline_data.data` del candidato, los codifica en base64 y los devuelve al frontend.

---

### Canalizaciones de datos y contexto

#### Canalización de API en el backend (`logic.py`)
Cuando una consulta para el estilista llega al backend:
1. `logic.py` verifica si se proporciona `voice_audio`. Si es así, invoca `stt_service.transcribe` para convertir el audio en una transcripción textual.
2. La transcripción es procesada por el Stylist Brain para generar una recomendación contextual.
3. El texto generado se envía a `tts_service.speak_to_bytes` usando la voz preferida del usuario.
4. Los bytes de salida se convierten a base64 y se devuelven en `tts_audio_base64`.
5. Cada etapa registra su latencia (`whisper_ms`, `stylist_brain_ms`, `tts_ms`) para monitorear el rendimiento.

---

### Arquitectura de frontend y cliente

#### Contenedor de Web Speech API (`speech.js`)
* **Mapeo BCP-47**: El frontend mapea los códigos de idioma locales de 2 letras a sus equivalentes completos BCP-47 (p. ej., `he` -> `he-IL`, `ar` -> `ar-SA`) para obtener las voces regionales correctas de síntesis de voz.
* **Garantía de carga de voces**: Chrome y Safari cargan las voces nativas del sistema de forma asíncrona. El frontend prepara las voces mediante un listener envuelto en una promesa sobre el evento `voiceschanged`:
  ```javascript
  const synth = window.speechSynthesis;
  synth.addEventListener('voiceschanged', () => resolve(synth.getVoices()));
  ```
* **Jerarquía de coincidencia de voces**: Si falta la voz regional exacta, recurre al prefijo del idioma principal o al código de idioma base antes de usar el inglés estándar de forma predeterminada.

#### Respaldo de TTS local
Si el backend no devuelve `tts_audio_base64` (o si es nulo), el frontend utiliza el motor nativo de texto a voz del navegador cliente:
```javascript
// Native browser speech fallback call
if (ttsSupportedRef.current && !audioUrl) {
  await speak(spokenText, userLang);
}
```

#### Esquema de Piper TTS sin conexión en el dispositivo (entornos móviles cliente)
Para plataformas móviles (Expo / React Native, Android nativo e iOS nativo) donde se deben omitir los servidores para operar sin conexión:
* **Línea base de motor y tiempo de ejecución**: Apunta a **Piper TTS `v1.8.0`** ([`OHF-Voice/piper1-gpl`](https://github.com/OHF-Voice/piper1-gpl/releases)) y **Sherpa-ONNX `v1.13.8`** (`k2-fsa/sherpa-onnx`, que incluye `onnxruntime v1.28.2`).
* **Capacidades de Piper `v1.8.0`**: Admite streaming con modelos divididos (`model.encoder.onnx` + `model.decoder.onnx` con ~0.2 s de tiempo hasta el primer audio en `libpiper`), `HebrewPhonemizer` (diacríticos/niqqud basados en Nakdimon), tailandés nativo (`TLTK`), validación estricta de fonemas con `ValueError` y ejecución multihilo de `onnxruntime` ~3× más rápida.
* **Enlaces móviles de Sherpa-ONNX `v1.13.8`**:
  * **React Native / Expo (SDK 57, RN 0.86.3)**: Requiere **EAS Dev Client / `npx expo prebuild`** (no Expo Go). El candidato principal TurboModule es `react-native-sherpa-onnx` (`XDcobra`, incluye plugin de configuración de Expo, actualmente fijado en `v1.12.x`), o la alternativa multiplataforma `@siteed/sherpa-onnx.rn` (`v1.3.1`, iOS/Android/Web WASM).
  * **Android nativo (Kotlin)**: JitPack `com.github.k2-fsa:sherpa-onnx:v1.13.8` usando `OfflineTtsVitsModelConfig` dentro de `OfflineTtsModelConfig` -> `OfflineTtsConfig`.
  * **iOS nativo (Swift)**: Swift Package Manager (`Package.swift`, correcciones de SPM para iOS en `v1.13.6+`) o `.xcframework` (`./build-ios.sh`) usando `SherpaOnnxOfflineTtsConfig`.
* **Arquitectura de componentes**:
  1. **Modelo y configuración (`*.onnx` o divididos `*.encoder.onnx` + `*.decoder.onnx`, `*.onnx.json`)**: Pesos de voz preentrenados descargados bajo demanda.
  2. **Tokens (`tokens.txt`)**: Mapea fonemas a capas de salida específicas del modelo.
  3. **Léxico (`lexicon.txt`, opcional)**: Mapea palabras directamente a sonidos fonéticos.
  4. **Fonemizador (`espeak-ng-data`)**: Recursos compilados que ejecutan la traducción de fonemas específica de cada idioma en el dispositivo.
* **Mapeo predeterminado para 13 idiomas**: La app establece automáticamente `preferred_voice_id` durante el registro o los cambios de idioma, eliminando configuraciones manuales en menús desplegables. Once idiomas utilizan voces Piper sin conexión; hebreo y japonés utilizan la voz del sistema Android (`expo-speech`):
  * **Inglés (`en`)**: `en_US-ryan-medium` (Piper)
  * **Hebreo (`he`)**: `he_IL-hebrew-medium` (voz del sistema Android `he-il-x-heb-local`; el modelo Piper de hebreo requiere un fonemizador que Sherpa-ONNX no incluye)
  * **Árabe (`ar`)**: `ar_JO-kareem-low` (Piper)
  * **Español (`es`)**: `es_ES-carl-medium` (Piper)
  * **Francés (`fr`)**: `fr_FR-siwis-medium` (Piper)
  * **Alemán (`de`)**: `de_DE-thorsten-medium` (Piper)
  * **Italiano (`it`)**: `it_IT-riccardo-medium` (Piper)
  * **Portugués (`pt`)**: `pt_BR-faber-medium` (Piper)
  * **Neerlandés (`nl`)**: `nl_NL-alex-medium` (Piper)
  * **Ruso (`ru`)**: `ru_RU-dmitri-medium` (Piper)
  * **Chino (`zh`)**: `zh_CN-huayan-medium` (Piper)
  * **Japonés (`ja`)**: `ja_JP-koko-medium` (voz del sistema Android; no hay ningún archivo Piper publicado)
  * **Hindi (`hi`)**: `hi_IN-rohan-medium` (Piper)
* **Tal como se distribuye en `apps/mobile`**: La app utiliza `@siteed/sherpa-onnx.rn@1.3.1` (tiempo de ejecución Sherpa-ONNX `v1.13.0`) con una corrección de `patch-package` para su `Tts.kt` en Kotlin. Los archivos de voz se descargan una sola vez desde el lanzamiento `tts-models` de `k2-fsa/sherpa-onnx`. Consulta `piper_integration.md`, sección 4, para ver el mapa de código, las lecciones aprendidas y la lista de verificación de pruebas.
