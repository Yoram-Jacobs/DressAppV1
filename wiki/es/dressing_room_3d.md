# Probador Virtual 3D y Vista 3D

Inspecciona prendas individuales de cerca en 3D o pruébate atuendos completos en capas sobre tu avatar 3D personal desde cualquier ángulo.

## Descripción general

El **Probador 3D** te permite girar en 360°, hacer zoom sobre las telas, activar o desactivar capas del conjunto y ver cómo cae un atuendo completo sobre tu avatar 3D antes de vestirte. Cuando quieras examinar una sola pieza por separado, como un hoodie, una camisa con cuello, un par de tacones, un bolso o un sombrero, la **Vista 3D** abre esa prenda de inmediato sin esperar a que cargue el avatar.

## Requisitos previos

- Una o más prendas guardadas en tu **Armario** (o previsualizadas en **Añadir prenda**).
- Un navegador moderno (Google Chrome o Apple Safari) o un dispositivo móvil con gráficos **WebGL** activados.
- *(Opcional)* Medidas corporales guardadas en tu **Perfil** para que el avatar 3D coincida con tus proporciones, además de fotos frontales, traseras y laterales agrupadas mediante **Grupos de prendas** para ver texturas 3D desde múltiples ángulos.

## Instrucciones paso a paso

1. **Abre el Probador 3D o la Vista 3D individual**:
   - **Prueba de atuendo completo en 3D**: Toca **Probar en 3D** desde el **Planificador de Atuendos**, Atuendos Guardados o las tarjetas de atuendo de Estilista, o toca **Probador 3D** en tu **Armario** o en la pantalla de vista previa de **Añadir prenda** (en móvil, abre **Probar en 3D** desde la vista previa del Planificador de Atuendos).
   - **Vista 3D de una sola prenda**: Abre la página de detalles de cualquier prenda en web y toca **Vista 3D** para inspeccionar ese artículo por separado de inmediato. Toca **Mostrar avatar** dentro del estudio en cualquier momento para ver cómo queda en tu modelo 3D, o **Solo prenda** para ocultar el avatar nuevamente.
2. **Orbita, haz zoom y cambia las vistas de cámara**:
   - Arrastra en cualquier parte del lienzo para girar 360°, pellizca o haz scroll para acercar y usa los botones de cámara predefinidos (**Cuerpo entero**, **Parte superior**, **Parte inferior**, **Vista lateral**, **Vista trasera**, **Giro 360°** y **Restablecer vista**) para encuadrar cada ángulo.
3. **Administra las capas del conjunto**:
   - Despliega **Capas del conjunto** para ver las prendas apiladas en orden natural de vestir (desde camisetas base y pantalones hasta abrigos, calzado y accesorios).
   - Toca el ícono del **Ojo** junto a cualquier capa para ocultarla o mostrarla temporalmente, o toca una fila de prenda para abrir sus detalles completos.
4. **Usa los controles inteligentes de prenda y avisos de conflicto**:
   - Aparecen interruptores contextuales automáticamente cuando llevas prendas compatibles: **Capucha puesta / Capucha bajada** (hoodies y abrigos con capucha), **Cuello abierto / Cuello abotonado** (camisas con cuello; se abotona automáticamente con corbata) y **Bandana completa / Banda doblada** (bandanas y cintas para el cabello).
   - Si tu atuendo tiene un conflicto de capas, activa **Requiere atención** para marcar la prenda afectada directamente en 3D.
5. **Visualiza fotos multiángulo y ajuste realista**:
   - Las prendas vinculadas con fotos frontales, traseras y laterales mediante **Grupos de prendas** muestran texturas reales fotografiadas por todos los lados; las prendas con una sola foto generan automáticamente una parte trasera limpia a juego.
   - El calzado de tacón ajusta la postura y la altura del avatar, mientras que sombreros, hiyabs, capuchas, guantes y calzado cerrado acomodan el cabello, las manos o los pies superpuestos para que no sobresalgan.

## Resultados esperados

La **Vista 3D** abre prendas individuales de inmediato por sí solas, mientras que el **Probador 3D** renderiza atuendos completos en capas a 360° con rotación fluida, preajustes de cámara, controles de visibilidad de capas y botones funcionales para capucha, cuello y bandana.

## Solución de problemas

- **El estudio 3D se queda en blanco tras cambiar de pestaña o bloquear mi teléfono**: Espera un momento a que el aviso automático **Restaurando el estudio 3D…** recargue la vista 3D. En móvil, toca **Reintentar**, o toca **Cambiar a 2D** para volver de inmediato a tu vista previa de atuendo en 2D sin perder tu selección.
- **El estudio 3D no se abre en absoluto**: Comprueba que **WebGL** y la aceleración por hardware estén activados en la configuración de tu navegador, o prueba con un navegador o dispositivo moderno.
- **No aparecen los botones de Capucha, Cuello o Bandana**: Estos controles inteligentes aparecen automáticamente solo cuando el atuendo actual incluye una prenda compatible.

## Limitaciones

- Tanto las vistas previas 3D en web como en móvil requieren hardware y navegadores compatibles con WebGL; los dispositivos antiguos sin soporte WebGL deben usar la vista previa 2D del Planificador de Atuendos.
- Si una prenda solo tiene una foto frontal (y no tiene fotos traseras o laterales vinculadas mediante **Grupos de prendas**), el motor 3D crea automáticamente una parte trasera limpia a juego en lugar de mostrar estampados traseros reales fotografiados.
- En la aplicación móvil, el **Probador 3D** se abre actualmente desde la vista previa del **Planificador de Atuendos**; la **Vista 3D** independiente en las páginas de detalles de cada prenda está disponible actualmente en web.
