# Manual Técnico Completo del Usuario de DressApp

Manual de usuario completo y guía de referencia técnica para el ecosistema de armario personal de DressApp, su motor de estilismo, el mercado circular y los paneles de administración.

---

## 1. Descripción General y Pila Tecnológica

DressApp es un gestor de armario personal, asesor de estilismo y mercado circular impulsado por IA. Ayuda a los usuarios a gestionar sus prendas de vestir de forma digital, recortarlas y etiquetarlas automáticamente, recibir recomendaciones de atuendos adaptadas al clima y a su calendario, escanear Pasaportes Digitales de Productos de la UE (DPP) y comercializar o intercambiar prendas.

### Propuesta de Valor Principal
- **Digitalización del Armario**: Procesamiento de fotos capturadas o subidas con eliminación automatizada del fondo, categorización de ropa y generación de etiquetas de atributos.
- **Planificador de Atuendos (Outfit Planner)**: Constructor interactivo basado en carruseles y ranuras dentro de AI Stylist con filtros por clima, calendario, código de vestimenta, estilismo automático con IA en un toque y métricas de armonía en vivo.
- **Probador Virtual 3D y Vista 3D (3D Try-On Dressing Room & 3D View)**: Estudio WebGL 3D interactivo para girar, acercar, inspeccionar prendas individuales, alternar capas y previsualizar atuendos completos sobre tu avatar 3D en Web y Móvil.
- **Estilista Virtual con IA (AI Virtual Stylist)**: Un agente conversacional que revisa contextualmente tu armario, eventos de Google Calendar y pronósticos meteorológicos locales para sugerir atuendos diarios.
- **Mercado Circular (Circular Marketplace)**: Compra, venta, intercambio y alquiler seguro de ropa entre pares (peer-to-peer) para reducir los residuos de la moda rápida.
- **Analítica de Costo por Uso (CPW)**: Información detallada sobre el valor de capitalización del armario, tasas de utilización y optimización del uso.

### Arquitectura Tecnológica
- **Backend Edge**: Python 3.11 con FastAPI, utilizando controladores asíncronos Motor conectados a una base de datos dedicada MongoDB 7.0 en servidores propios (on-premises) sobre almacenamiento NVMe.
- **Frontend SPA y Estudio 3D**: Aplicación de página única (SPA) en React 19 que utiliza almacenes personalizados basados en `useSyncExternalStore` (`stylistStore`, `dailySuggestionsStore`, `useOutfitStore`, `useClosetStore`, `useSuitcaseStore`), Tailwind CSS, primitivas de Shadcn/UI, estudio de probador 3D en Three.js / React Three Fiber y `react-i18next` con soporte para 13 idiomas locales.
- **Optimización de Estado y Red**: Deduplicación de solicitudes en curso, almacenamiento en caché de 15 minutos en los stores y revalidación de pestañas mediante `visibilitychange`, logrando cero solicitudes GET en segundo plano cuando la aplicación está inactiva.
- **Aprendizaje Automático Local y Cálculo de Tallas**: Recorte de fondo local en CPU con U2-Net (`rembg`), segmentación de prendas con SegFormer-b2, incrustaciones (embeddings) con Fashion-CLIP y modelo de regresión de medidas corporales físicas ANSUR II (`body_predictor.py`). Los modelos de visión de Gemini impulsan el etiquetado automático de prendas en todos los planes (con respaldo local cuando está configurado).
- **STT/TTS Conversacional**: Reconocimiento de voz Web Speech en tiempo real del lado del cliente como respaldo, modulaciones multimodales de Gemini del lado del servidor y motores sin conexión Piper/Sherpa-ONNX en el dispositivo.
- **Servicios de Integración Externa**: API de OpenWeatherMap para consultas meteorológicas, Google Calendar OAuth para exportación de agendas diarias, autocompletado de direcciones con OpenStreetMap (Nominatim) y APIs REST de PayPal Subscriptions/Checkout.

---

## 2. Requisitos Previos

### Requisitos del Entorno de Servidor (Host)
- **Hardware**: VPS con un mínimo de 8 GB de RAM (por ejemplo, VPS Hetzner CPX32 que aloja `dressapp.co` en producción).
- **Dependencias**: Pila de Docker y Docker Compose (incluyendo MongoDB 7.0 en servidores propios, backend, servidor de inferencia eyes, frontend y terminación TLS con Caddy).
- **Variables de Entorno**: Configuración de claves de API (`GEMINI_API_KEY`, `EYES_API_TOKEN`, `DEEPGRAM_API_KEY`, `OPENWEATHER_API_KEY`, `PAYPAL_LIVE_CLIENT_ID/SECRET` y tokens OAuth de Google Calendar).

### Requisitos de la Aplicación para el Usuario
- **Navegador Web**: Google Chrome o Apple Safari con WebGL habilitado (necesario para una visualización fluida del Estudio de Prueba 3D y compatibilidad completa con funciones de voz).
- **Aplicación Móvil**: Aplicación DressApp para iOS o Android con soporte gráfico WebView para vistas previas 3D integradas desde el Planificador de Atuendos.
- **Permisos**: Conceder permiso de Cámara (para fotografías de prendas y escaneo de códigos QR) y permiso de Micrófono (para conversaciones de voz).
- **Configuración de Plataforma Zero-BYOK**: Todos los planes (**Free**, **Manager** y **Professional**) funcionan sobre el mismo servicio de estilismo y visión sin necesidad de claves de API proporcionadas por el usuario.
- **Red**: Conexión activa para el escaneo del armario y el estilismo, con almacenamiento en caché IndexedDB que permite explorar el catálogo sin conexión.

---

## 3. Instrucciones Paso a Paso

### 3.1 Registro de Prendas (Añadir Artículos)
PARADIGMAS DE REGISTRO: Fotografía, Pasaportes Digitales de Producto de la UE y Recibos de Comercio Digital.

#### A. Cámara Interactiva, Carga de Lotes Mixtos y Enrutamiento Automático de 3 Flujos
1. Navega hasta la pantalla **Añadir Prenda** (*Add Item*).
2. Selecciona **Tomar Foto** (abre la cámara nativa) o haz clic en **Subir Fotos** (abre el selector de archivos). Puedes subir múltiples fotos con características mixtas en un mismo lote (prendas individuales, conjuntos completos en una persona/maniquí y pilas/grupos de ropa no vestida) sin elegir pestañas manuales de flujo.
3. El cliente calcula en el navegador el hash SHA-256 y dHash horizontal (~100-180ms) de cada imagen para comprobar duplicados frente a tu armario.
4. Si se encuentra una coincidencia, se abre el **Diálogo de Duplicados** mostrando vistas previas. Selecciona **Omitir** (*Skip*) o **Añadir de todos modos** (*Add anyway*).
5. **Enrutamiento Automático de 3 Flujos (`detect_photo_pipeline`)**: Para cada foto aceptada, `clothing_parser.py` inspecciona las máscaras semánticas de SegFormer (`face_skin_ratio`, `anatomical_stack`, componentes conectados) y envía automáticamente la foto a:
   - **Flujo `single`**: Prenda individual aislada con recorte alfa de estudio (`rembg` + intersección de máscara SegFormer).
   - **Flujo `multi`**: Conjunto de varias prendas vestido por un modelo o maniquí, extrayendo recortes separados de parte superior, inferior, abrigo, calzado y accesorios.
   - **Flujo `mass`**: Grupos de ropa no vestida, composiciones planas o prendas colgadas en percheros (`parse_unworn_cluster`), separando componentes desconectados y aplicando división por color sin fragmentar gráficos impresos.
6. El servidor transmite fotogramas NDJSON progresivos (`detect`, `field`, `item`, `done`) en segundos, permitiéndote editar detalles de inmediato mientras el backend completa el etiquetado, incluyendo la clasificación precisa entre **Sudaderas y Hoodies** (*Sweatshirts & Hoodies*) frente a **Camisetas** (*T-Shirt*) y más de 60 **prendas tradicionales y culturales** en los 13 idiomas.
7. Verifica las etiquetas detectadas automáticamente (color, tela, corte, estampado, código de vestimenta, ocasión). Si la forma del recorte es incorrecta, cambia el desplegable **Categoría**; esto activa SegFormer para volver a recortar la prenda automáticamente.
8. Haz clic en **Guardar** para pintar el artículo de forma optimista en la cuadrícula del armario de inmediato (~16ms) mientras concluyen en segundo plano las miniaturas WebP y las reparaciones generativas de Nano Banana.

#### B. Escaneo de Pasaportes Digitales de Producto de la UE (DPP)
1. Toca el botón **Escanear QR (DPP)** en la página Añadir artículo.
2. Concede permisos de cámara y alinea el código QR impreso en la etiqueta comercial de la prenda, o sube una captura de pantalla guardada del código QR.
3. El backend resuelve la URL y ejecuta comprobaciones de seguridad contra SSRF (bloqueando rangos de direcciones IP privadas).
4. El sistema extrae los esquemas JSON-LD para obtener la marca, composición de materiales, trazabilidad de la cadena de suministro, huella de carbono y pautas de cuidado.
5. Revisa los datos extraídos que se muestran en el panel acordeón verde **Datos DPP verificados** y haz clic en **Guardar**.

#### C. Importación de Recibos de Comercio Digital
1. Abre la pestaña **Importación digital** (*Digital Import*).
2. Elige un submodo: **Pegar texto**, **Subir imagen**, **Subir PDF** o introducir un **Enlace web**.
3. El backend utiliza modelos de visión multimodal para extraer los datos de la transacción (marca, precio, talla, categoría).
4. Los campos analizados quedan bloqueados por recibo para protegerlos frente a futuros reanálisis visuales. Haz clic en **Guardar** para confirmar.

---

### 3.2 Estilista Virtual Conversacional con IA
Describe tus dudas de estilo y recibe consejos hablados sobre atuendos con manos libres.

1. Navega hasta la pantalla **AI Stylist**.
2. Haz clic en el icono del micrófono `[Microphone]` en la barra de entrada del chat.
3. Di tu consulta en voz alta (por ejemplo, "¿Qué prenda superior combina con mis pantalones beige para un almuerzo al aire libre en un día lluvioso?").
4. Si Web Speech es compatible, tu voz se transcribe en vivo en el cuadro de entrada. Si no lo es, la aplicación graba un archivo WebM y lo sube.
5. El backend enruta las consultas de los usuarios gratuitos al contenedor Eyes en servidores propios (`Qwen 2.5 VL 3B` ajustado) y enruta a los usuarios de los planes Manager y Professional al modelo rápido en la nube (`Google Gemini 3.5 Flash`), con conmutación automática al motor Eyes en servidores propios en caso de alcanzarse límites de velocidad en la nube.
6. El estilista procesa el historial de tu armario, los pronósticos meteorológicos locales y los eventos del calendario para formular una propuesta de estilismo.
7. El estilista pronuncia la respuesta utilizando perfiles de voz preseleccionados (`puck`, `aoede` o `charon`).
8. Toca **Reproducir respuesta** (o **Replay** en modo hebreo) en la tarjeta para volver a escuchar el audio de voz.

---

### 3.3 Perfil, Preferencias y Dependencias de Subsistemas
La página de Perfil sirve como panel de control principal de DressApp. Los campos de configuración influyen directamente en el rendimiento, el enrutamiento y el comportamiento de los módulos posteriores.

##### Dependencias y Justificación de las Secciones del Acordeón

1. **Fotos y escenario de avatar dinámico 3D (`AvatarViewer2D`, `DynamicAvatar` y `closetGarmentFitter`)**
   - **¿Por qué es importante?**: Renderiza tu identidad visual en todos los lienzos de prueba mediante un escenario de modo dual: una malla humana 3D MB-Lab WebGL realista (`avatar_male_1.glb` y `avatar_female_1.glb`, con respaldo vectorial SVG Bézier 2D) o un recorte segmentado de tu foto de cuerpo real.
   - **Dependencias del subsistema**: El avatar 3D se adapta dinámicamente en un lienzo ortográfico de `200 x 450` según tu altura y contornos corporales (`scaleY` desacoplado de `scaleXZ`) y aplica 8 muestras realistas de tonos de piel Monk (`SkinTonePicker.jsx`). Los recortes fotográficos se segmentan del fondo mediante U2-Net local (`rembg`) y se reducen en el navegador a un máximo de 1280 px al 82 % de calidad para mantenerse dentro del límite de documentos de 16 MB de MongoDB. Tanto las 48 prendas preajustadas de onboarding como los recortes del armario del usuario se mapean mediante `closetGarmentFitter.js` y deformación de franjas horizontales en vivo (`FittedGarmentLayer`) sobre los hombros exactos, brazos extendidos, torso, piernas en postura en A y pies separados del avatar 3D. Haz clic en *Eliminar foto* para volver al instante al avatar 3D.

2. **Perfil de Estilo (Reglas de modestia, Código de vestimenta)**
   - **¿Por qué es importante?**: Establece límites personales para los atuendos recomendados, evitando que la IA genere sugerencias de estilo inapropiadas.
   - **Dependencias del subsistema**: Los parámetros seleccionados (por ejemplo, restricciones de vestimenta recatada) se incorporan directamente en los prompts de estilismo para Gemini 3.5 Flash-Lite, filtrando los resultados compatibles del armario antes de mostrarlos.

3. **Datos Personales (Nombre, Teléfono, Ocupación)**
   - **¿Por qué es importante?**: Personaliza el tono de comunicación y enruta las alertas de notificación.
   - **Dependencias del subsistema**: El nombre del usuario se inserta dinámicamente en los correos electrónicos y notificaciones push del sistema. El número de teléfono sirve como registro de respaldo para alertas programadas. El parámetro de ocupación se envía al LLM del estilista y al clasificador de personalización de Trend Scout para adaptar las propuestas.

4. **Medidas Corporales y Tallas (Modelo de Regresión ANSUR II y Predictor de Tallas)**
   - **¿Por qué es importante?**: Elimina las conjeturas sobre las tallas, permitiendo el cálculo automático de tallas comerciales, la comparación de tallas en tiendas externas y la superposición virtual precisa de capas.
   - **Dependencias del subsistema**: Al introducir 4 parámetros básicos (**Estatura**, **Peso**, **Cintura**, **Longitud del pie**), se activa el modelo de regresión ANSUR II de scikit-learn (`body_predictor.py`) para predecir automáticamente 6 dimensiones estructurales (*Hombros*, *Pecho*, *Cadera*, *Manga*, *Tiro interno*, *Costura exterior*).
     - **Traducción determinista de tallas**: Una vez predichas las medidas continuas, el motor de tallas del backend las convierte dinámicamente en tallas comerciales de ropa: **Talla de camisa** (XS-XXL según el pecho), **Talla de pantalón** (cintura en pulgadas), **Talla de calzado** (estándares de EE. UU. para hombre/mujer y de la UE según la longitud del pie y el género), **Talla de vestido** (EE. UU. 0-14+ según pecho, cintura y caderas) y **Talla de sostén** (banda + copa según el pecho y el bajo busto estimado).
     - **Autocompletado**: Estas tallas comerciales recomendadas se rellenan automáticamente en los campos del *Modo de edición detallada* dentro del panel de perfil.
     - **Integraciones**: Las medidas son consultadas directamente por los scripts de contenido de la extensión de Chrome **Asistente de compras** (*Shopping Assistant*) para leer las tablas de tallas en sitios web asociados (Zara, Asos) y recomendar tallas.

5. **Estilo de Vida (Estado civil, Sexo)**
   - **¿Por qué es importante?**: Adapta las recomendaciones predeterminadas y puntúa los algoritmos de contenido.
   - **Dependencias del subsistema**: La selección de sexo afecta directamente a la lógica de clasificación de las tarjetas diarias de Trend Scout. Si la categoría de una tarjeta de noticias no coincide con el sexo del usuario, el algoritmo aplica una penalización de puntuación de -2.0, relegándola en el feed.

6. **Enrutamiento de Modelos de IA y Planes de Suscripción (Enrutamiento por Niveles Zero-BYOK y Créditos)**
   - **¿Por qué es importante?**: Determina el enrutamiento de modelos por niveles y el consumo de créditos sin necesidad de claves de API del usuario.
   - **Dependencias del subsistema**: Los usuarios del nivel gratuito se enrutan al contenedor Eyes en servidores propios (`Qwen 2.5 VL 3B` ajustado). Los suscriptores de los planes Manager y Professional se enrutan al modelo rápido en la nube (`Google Gemini 3.5 Flash`), con respaldo automático de cuota hacia el motor Eyes en servidores propios.

7. **Programador y Notificaciones Push (Frecuencia, alarma diaria, enfoque de estilo)**
   - **¿Por qué es importante?**: Gestiona los envíos automáticos diarios de propuestas de estilo.
   - **Dependencias del subsistema**: Activa tareas programadas (cron jobs) de `APScheduler` en el backend FastAPI. Cada mañana, lanza notificaciones push mediante `pywebpush` utilizando las claves VAPID del cliente, ajustándose a los parámetros de enfoque de estilo seleccionados.

8. **Google Calendar (Sincronización OAuth, reglas de exportación)**
   - **¿Por qué es importante?**: Conecta tu armario directamente con tus eventos reales del calendario.
   - **Dependencias del subsistema**: Se autentica mediante Google OAuth. El programador consulta tu calendario para identificar eventos, da formato a los atuendos y envía los eventos de vestuario directamente a tu agenda de Google Calendar.

9. **Servicios de Ubicación (Seguimiento GPS, precisión meteorológica)**
   - **¿Por qué es importante?**: Coordina sugerencias adaptadas al clima y filtros de radio geográfico para transacciones locales.
   - **Dependencias del subsistema**: Activa la geocodificación inversa mediante `navigator.geolocation`. Las coordenadas se envían a la API de OpenWeatherMap para ajustar las recomendaciones del estilista (por ejemplo, ropa impermeable para aguaceros). También calcula distancias para anuncios locales del Mercado y expertos (por ejemplo, comprobaciones de radio en Lisboa).

10. **Voz e Idioma (Selección de voz del estilista virtual)**
    - **¿Por qué es importante?**: Establece los diccionarios de texto regionales y las modulaciones de voz.
    - **Dependencias del subsistema**: Controla el idioma activo de las traducciones mediante `react-i18next`. La selección de voz asigna códigos de voz BCP-47 (por ejemplo, `he-IL` o `ar-JO`) a las voces de síntesis Web Speech del cliente o a los modelos Piper TTS sin conexión.

11. **Invitar Amigos (API de enlace para compartir)**
    - **¿Por qué es importante?**: Proporciona un ciclo viral para ampliar gratuitamente la capacidad del armario.
    - **Dependencias del subsistema**: Añade el ID de MongoDB del usuario que invita a la URL. Los nuevos registros consultan dinámicamente este ID e incrementan de forma atómica el campo `closet_capacity_bonus` del referente en +10 espacios, modificando los límites de control en `closet.py`.

---

### 3.4 Panel de Estadísticas del Armario (Wardrobe Insights)
Analiza el valor de capitalización del armario, el seguimiento de uso de las prendas y los parámetros de costo por uso.

1. Navega hasta **Estadísticas del armario** (*Wardrobe Insights*).
2. **Revisar métricas**:
   - *Valor del armario (Closet Worth)*: Suma dinámica de los precios de compra.
   - *Utilización del armario (Closet Utilization)*: Porcentaje de prendas del armario utilizadas al menos una vez.
   - *Costo promedio por uso (CPW)*: Calculado como `Precio / Número de usos`.
3. **Gráficos de distribución**: Alterna entre las pestañas para ver las visualizaciones de Recharts:
   - *Paleta de colores*: Distribución de códigos hexadecimales asignados.
   - *Materiales*: Distribución porcentual de tejidos.
   - *Subcategorías*: Subcategorías asignadas.
4. **Clasificación de eficiencia**: Consulta las 5 prendas principales con las puntuaciones más bajas de costo por uso (CPW).

---

### 3.5 Planificador de Atuendos (Outfit Planner)
Combina, superpón en capas y revisa atuendos completos usando carruseles interactivos, filtros inteligentes, estilismo automático con IA en un toque y puntuación de compatibilidad.

1. Abre **AI Stylist** y cambia a la pestaña **Outfit Planner** (en móvil, abre directamente la vista del Planificador de Atuendos).
2. **Configura Contexto y Filtros**:
   - Haz clic en **View 7-Day Planner** para revisar tu calendario semanal o activa el interruptor **Google Calendar** en **Today's Agenda** para alinear tus atuendos con los eventos de hoy.
   - Filtra prendas disponibles por **Tag** o elige un código de vestimenta en **Style** (`All Styles`, `Casual`, `Smart-Casual`, `Business`, `Formal`, `Athletic`, `Traditional`). El clima local se carga automáticamente para guiar las capas.
3. **Arma tu Look Manualmente**:
   - Elige entre **Separates (Top & Bottom)** o **Full Body (Dress / Jumpsuit / Sari)**. Al cambiar de modo se bloquean las ranuras incompatibles para evitar combinaciones erróneas (haz clic en **Switch to this** cuando quieras cambiar de modo).
   - Desliza o desplaza los carruseles horizontales por categoría (**Outerwear**, **Full Body**, **Top**, **Bottom**, **Footwear** y **Accessories**), activando o desactivando **Outerwear** o **Accessories** según necesites.
   - Toca cualquier prenda centrada en Web para abrir su ficha rápida, o en Móvil usa el icono **Lock** en una ranura para fijar prendas favoritas mientras cambias las demás.
4. **Estilismo Automático con IA en un Toque (`Auto`)**: Toca **Auto** (usa 1 crédito de IA) para girar los carruseles y generar un conjunto adaptado al clima y calendario de tu armario, junto con **Stylist's Advice** explicando por qué funciona la combinación.
5. **Revisa Capas y Previsualiza en el Avatar**:
   - Revisa cualquier aviso en vivo **Needs Attention** por conflicto térmico o de capas y toca una sugerencia de reemplazo para cambiarla al instante, o toca **Save Anyway**.
   - En la vista previa inferior, inspecciona el lienzo del avatar 2D: cuando un atuendo incluye abrigo sobre una prenda superior, aparecen automáticamente lado a lado los lienzos **With Outerwear** y **Without Outerwear**. Toca cualquier prenda en el avatar para ir directo a sus detalles.
6. **Revisa Armonía y Métricas**: Abre **Pieces** para ver cada prenda del conjunto, o cambia a **Metrics** para ver barras de progreso y porcentajes en 6 criterios:
   - *Color Harmony* (armonía cromática)
   - *Pattern Compatibility* (equilibrio de estampados)
   - *Body Fitting* (ajuste de talla y silueta)
   - *Weather Match* (adecuación a temperatura y estación)
   - *Event Match* (adecuación a la ocasión)
   - *Location Match* (código de vestimenta y reglas de modestia)
7. **Guarda, Renombra, Comparte o Prueba en 3D**: Toca **Save Outfit** para guardar el look en tu colección, pulsa el icono del lápiz para editar nombre o descripción, usa **Share** para compartirlo o toca **3D Try-On** para verlo en 3D.
8. **Cambiar prendas en un Look diario**: En la tarjeta o vista de detalle del **Look diario** de hoy o mañana en **Estilista**, toca **Editar prendas**, marca una o más piezas (`Toca una o más prendas para cambiarlas:`) y pulsa **Cambiar seleccionadas** (o **Cancelar**). El **Planificador** se abrirá mostrando solo las filas de categorías de las capas que elegiste mientras mantiene intactas todas las demás prendas. Desliza para elegir reemplazos o toca **Mostrar todas las capas** para ver todas las filas de categorías (y **Solo seleccionadas** para volver a reducir la vista). Toca **Actualizar look diario** (o **Actualizar de todos modos** si aparece un aviso de abrigo o capas) para guardar el atuendo actualizado en el lugar (`¡Sugerencia diaria actualizada!`, 0 créditos adicionales).

---

### 3.6 Probador Virtual 3D y Vista 3D (3D Try-On Dressing Room & 3D View)
Inspecciona prendas individuales en 3D independiente o prueba atuendos completos en capas sobre un avatar 3D interactivo y personalizable.

1. **Abre `3D Try-On` o `3D View`**:
   - **Prueba de Atuendo Completo (`3D Try-On`)**: Toca **3D Try-On** en el Planificador de Atuendos, Atuendos Guardados, tarjetas de AI Stylist o el botón **3D Dressing Room** en tu **Armario (Closet)** o pantalla de vista previa de **Añadir Artículo** (y en Móvil dentro del Planificador de Atuendos).
   - **Vista 3D Independiente (`3D View`)**: Abre la página de detalles de cualquier prenda y toca **3D View** para inspeccionarla sola en 3D al instante, sin descargar el modelo del avatar. Toca **Show Avatar** dentro del estudio cuando quieras ver cómo queda sobre tu avatar 3D, o **Garment Only** para ocultarlo de nuevo.
2. **Navega por el Estudio 3D**:
   - Arrastra en cualquier punto del lienzo para girar 360°, pellizca o haz scroll para hacer zoom y utiliza los botones predefinidos de cámara (**Full Body**, **Upper Body**, **Lower Body**, **Side view**, **Back view**, **360° Rotate** y **Reset**) para encuadrar cada ángulo.
3. **Personaliza Ajuste, Capas y Estados de Prenda**:
   - Abre el cajón plegable **Outfit Layers** para ver las prendas apiladas en orden físico de vestimenta (desde capas base hasta abrigos y accesorios). Haz clic en el icono **Eye** de cualquier capa para ocultarla o mostrarla temporalmente, o toca la fila para abrir los detalles de la prenda.
   - Cambia controles contextuales que aparecen automáticamente cuando aplican: **Hood On / Hood Off** (sudaderas y abrigos con capucha), **Collar Open / Collar Buttoned** (camisas con cuello) y **Full Bandana / Folded Band** (bandanas y diademas).
   - Si el atuendo presenta un conflicto de capas, activa **Needs Attention** para resaltar en 3D la prenda afectada.
4. **Fotos Multiángulo y Realismo de Capas**:
   - Las prendas agrupadas con fotos frontales, traseras y laterales mediante **Item Groups** muestran texturas reales desde todos los ángulos en 3D; las prendas con una sola foto sintetizan automáticamente una textura trasera limpia a juego.
   - El calzado de tacón ajusta naturalmente la postura y altura del avatar, mientras que sombreros, hijabs, capuchas, guantes y calzado cerrado retraen suavemente el cabello o extremidades superpuestas para evitar intersecciones visuales.

---

### 3.7 Asistente de Maleta (Suitcase Assistant)
Organiza tus necesidades de equipaje para viajes sin llevar ropa de más.

1. Ve a la página **Maleta** (*Suitcase*) y completa el formulario de contexto del viaje (destino, fechas de inicio y fin, categoría del viaje, eventos del calendario).
2. La IA genera una lista de equipaje personalizada y atuendos diarios basados en la duración del viaje y los pronósticos meteorológicos.
3. Revisa el progreso del equipaje. Si falta algún artículo importante (por ejemplo, un paraguas para la lluvia o un bañador para la playa), el sistema te avisa y sugiere opciones compatibles del mercado o de tiendas locales.
4. Utiliza el cuadro de chat integrado para afinar las sugerencias (por ejemplo, "Cambia el día 2 a ropa informal de noche"). El asistente edita la maleta conservando el resto de la lista.
5. Toca **Aprobar maleta** (*Approve Suitcase*) para finalizar tu plan.

---

### 3.8 Programador y Recordatorios Push
Configura alertas diarias de estilismo para recibir recomendaciones de atuendos automáticamente.

1. Abre **Perfil** y ve a **Programador y Push** (*Scheduler & Push*).
2. Activa las notificaciones, establece una hora de notificación diaria, la frecuencia semanal y el tema de enfoque de estilo.
3. Cada mañana, la tarea programada en segundo plano (`APScheduler`) comprueba los pronósticos meteorológicos y envía una notificación push.
4. Toca la notificación en tu dispositivo (o consulta el Centro de notificaciones de la aplicación web) para abrir un diálogo de propuestas que muestra 3 sugerencias de estilo.
5. Guarda una sugerencia directamente en tu **Diario de armario** (*Wardrobe Diary*), o toca **Editar prendas** en un **Look diario** para cambiar las piezas seleccionadas en el **Planificador** sin costo adicional de créditos.

---

### 3.9 Mercado (Reventa, Alquiler, Intercambio y Donación)
Participa en el mercado circular de moda entre pares (peer-to-peer).

- **Crear un anuncio**: Abre la página de detalles de un artículo, selecciona **Editar intención** (*Edit Intent*) y elige una opción no privada:
  - *En venta (For Sale)*: Introduce el precio de venta y la moneda (detecta tu moneda predeterminada según las preferencias regionales).
  - *Alquiler (Rent)*: Establece la tarifa diaria de alquiler y las condiciones de préstamo.
  - *Intercambio (Swap)*: Marca el artículo como abierto a trueque.
  - *Donar (Donate)*: Publica el artículo de forma gratuita.
- **Sincronización de estado**: Los anuncios se propagan automáticamente al feed. El cliente utiliza `useSyncExternalStore` y el almacenamiento en caché de IndexedDB para cargar los parámetros de búsqueda con latencia cero.
- **Sandbox de prueba virtual**: Los arrendatarios o compradores pueden probar cómo combina un artículo anunciado con las prendas de su armario privado antes de finalizar la compra.
- **Pago transaccional**:
  - *Compra/Alquiler*: Completa la transacción mediante los botones integrados de PayPal. Los webhooks capturados notifican al vendedor, cambian el estado del anuncio a vendido/alquilado y registran las transacciones en el libro mayor descontando la comisión del 7 % de la plataforma.
  - *Trueque (Intercambio)*: Los interesados en intercambiar proponen trueques. El anunciante recibe correos electrónicos de confirmación para aceptar o rechazar la propuesta.

---

### 3.10 Panel de Administración (Admin Panel)
Validación de disponibilidad del sistema, contabilidad financiera y gestión de cuentas de usuario.

1. Navega hasta `/admin` (disponible para roles de administrador).
2. **Resumen general (Overview)**: Audita los volúmenes brutos y los resúmenes de ingresos por comisiones de la plataforma. Inspecciona la **Tabla de actividad de proveedores** (*Provider Activity Table*) para ver las estadísticas de disponibilidad de los servicios conectados (API de Gemini, latencia del servicio meteorológico y tasas de error).
3. **Proveedores (Providers)**: Haz clic en **Verificar clave** (*Verify Key*) para enviar un ping directo a la API de Gemini. Activa o desactiva el interruptor **Anulación de visión Eyes** (*Eyes Vision Override*) para enrutar el análisis de imágenes entre el endpoint predeterminado de Gemini y un contenedor local.
4. **Usuarios (Users)**: Consulta los créditos activos, roles y pagos acumulados. Utiliza acciones directas para promover o degradar usuarios.
5. **Anuncios (Listings)**: Consulta los estados de los anuncios y cambia los indicadores activos para suspender artículos fraudulentos.

---

## 4. Resultados Esperados

- **Registro de prendas**: Los artículos aparecen inmediatamente en la cuadrícula del armario (~16 ms). Los recortes de fondo generan resultados PNG limpios y transparentes.
- **Insignia de verificación DPP**: Al escanear pasaportes válidos se muestra la tarjeta informativa verde con detalles de sostenibilidad.
- **Planificador de Atuendos**: Cambiar entre Separates y Full Body bloquea limpiamente las ranuras incompatibles, **Auto** gira los carruseles con consejos de estilismo de IA aparecen lienzos duales **With / Without Outerwear** junto con 6 métricas en porcentaje y los cambios de prendas del **Look diario** se guardan en el lugar (`¡Sugerencia diaria actualizada!`).
- **3D Try-On y 3D View**: La **3D View** independiente se abre directamente en la prenda sin esperar al modelo del avatar, mientras que **3D Try-On** renderiza prendas en capas en orden físico con rotación fluida de 360°, controles funcionales de Capucha/Cuello/Capas y texturas multiángulo.
- **Respuesta por voz**: Las respuestas de texto del estilista virtual reproducen audio hablado automáticamente con un indicador visual de onda sonora.
- **Suscripciones**: Actualizar a un plan Manager o Professional elimina de inmediato el aviso de límite de capacidad del armario.

---

## 5. Solución de Problemas

### Error HTTP 402 Payment Required
- **Problema**: Registro bloqueado. Has alcanzado el límite base de 50 artículos en el armario (o hasta 150 artículos con bonificaciones por recomendación).
- **Solución**: Ve a la **página de Precios** (`/pricing`) y suscríbete al plan Manager o Professional, o comparte tu enlace de invitación para obtener +10 espacios por cada registro (hasta un máximo de 150 artículos).

### Bloqueo SSRF / Error de DNS en DPP
- **Problema**: La URL del pasaporte QR escaneado no se puede analizar.
- **Solución**: El analizador bloquea direcciones IP privadas (por ejemplo, `127.0.0.1`, `192.168.x.x`) para proteger los servidores internos. Asegúrate de que los códigos QR apunten a dominios públicos.

### Permiso de Cámara / Micrófono Denegado
- **Problema**: El visor de captura/escaneo muestra una pantalla de error con una 'X', o falla el dictado por voz.
- **Solución**: Abre los permisos del navegador, habilita el acceso a la Cámara y al Micrófono para el dominio y vuelve a cargar la página.

### Fallo en el Chat del Estilista / Límites de Velocidad
- **Problema**: El chat muestra errores o se congela.
- **Solución**: El servidor intercepta los límites de velocidad `429` de Gemini y recurre a un algoritmo de selección de armario basado en reglas o al motor local Eyes. Verifica tu conexión a Internet.

### Pantalla en Blanco o Pérdida de Contexto en el Estudio 3D
- **Problema**: El probador 3D queda en blanco después de cambiar de pestaña del navegador, bloquear el teléfono o alcanzar límites de memoria gráfica.
- **Solución**: Espera brevemente a que el aviso automático **Restoring 3D Studio…** recargue la escena WebGL. En Móvil, toca **Retry** dentro del modal 3D o toca **Switch to 2D** para volver de inmediato a la vista previa del avatar 2D. Verifica que la aceleración por hardware / WebGL esté habilitada en tu navegador.

### Picos de Falta de Memoria (OOM) en el VPS
- **Problema**: Picos de uso de CPU/RAM durante los procesos de subida.
- **Solución**: El registro de prendas utiliza bloqueos de cola secuenciales para lotes de más de 5 artículos. Asegúrate de que el servidor disponga de al menos 4 GB de RAM.

---

## 6. Limitaciones

- **Créditos del Look diario**: Generar una sugerencia diaria totalmente nueva usa 1 crédito en el plan Gratuito, mientras que cambiar prendas individuales manualmente con **Editar prendas** usa 0 créditos adicionales.
- **APIs Web Speech del Navegador**: La transcripción nativa de voz a texto está restringida a Chrome y Safari; los demás navegadores recurren a la entrada de texto estándar.
- **Requisito WebGL para el Estudio 3D**: Tanto las vistas 3D en Web como en Móvil requieren hardware y navegadores compatibles con WebGL; los dispositivos antiguos sin soporte WebGL deben usar la vista previa 2D del Planificador de Atuendos.
- **Texturas Traseras 3D en Prendas de Una Sola Foto**: Si una prenda solo tiene una foto frontal (y no tiene fotos traseras o laterales vinculadas mediante **Item Group**), el motor 3D sintetiza automáticamente una textura trasera limpia a partir del tejido frontal en lugar de mostrar estampados traseros fotografiados.
- **Punto de Entrada 3D en Móvil**: En la aplicación móvil, **3D Try-On** se abre desde la vista previa del Planificador de Atuendos; la vista independiente **3D View** en detalles de prendas individuales está disponible actualmente en Web.
- **Modulaciones sin Conexión en el Cliente**: La síntesis de voz sin conexión Piper ONNX en dispositivos móviles utiliza menos perfiles de voz que el módulo de audio de Gemini en el servidor.
- **Restricciones de Tamaño de Imagen**: Las subidas de avatar y perfil se comprimen localmente en el navegador al 82 % de calidad para mantenerse dentro del límite de documento de 16 MB de MongoDB.
- **Alcance del Análisis de Recibos**: Los recibos muy borrosos, distorsionados o escritos a mano pueden fallar en la extracción de datos.
