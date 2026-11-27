# Transcribir y traducir una conversación

Instala Voice Bridge con el [paquete de Windows](../README.md#instalación-en-windows). Para usar voz real necesitas un micrófono, auriculares, conexión a internet y una clave de proyecto de Soniox con transcripción en tiempo real. El proveedor mide el consumo de sus API.

## Transcribir el micrófono

1. En **Settings**, guarda la clave de proyecto. Habilita en Soniox la emisión de claves temporales para el dictado.
2. En **Transcription**, pulsa **Start transcription** y concede acceso al micrófono predeterminado de Windows. Di «La reunión empieza el lunes». Observa el texto provisional mientras hablas y la frase confirmada cuando haces una pausa.
3. Pulsa **Stop transcription** al terminar. Copia las frases que quieras conservar antes de salir de la pestaña. Al cambiar de pestaña la aplicación detiene la captura y limpia el texto.

## Escuchar una traducción

Preview y Zoom usan el nombre completo del dispositivo que muestra Windows. Si dos dispositivos tienen exactamente el mismo nombre, cambia el nombre de uno en Windows y actualiza la lista en Voice Bridge.

1. En **Preview**, selecciona tu micrófono físico y tus auriculares. Configura **I speak** como español y **Translate my voice to** como inglés.
2. Pulsa **Start preview**, pronuncia una frase corta y escucha el resultado. Pulsa **Stop preview** antes de cambiar a la ruta de Zoom.
3. En **Settings** puedes seleccionar una voz de salida de tu proyecto. La clave de organización sirve para consultar el saldo. Grabar o cargar una muestra para clonar una voz es opcional.

## Usar Zoom con audio traducido

1. Para enviar tu voz necesitas un par de dispositivos de audio virtual. Para traducir también lo que dicen los demás necesitas un segundo par independiente. Los controladores deben obtenerse del proveedor con su licencia. Configura la salida a 48 kHz en Windows.
2. En **Settings**, selecciona el micrófono y los auriculares físicos. En **Zoom** de Voice Bridge, elige el extremo de reproducción del cable de salida (por ejemplo, **CABLE Input**). En **Zoom Workplace**, elige el extremo de grabación de ese mismo cable (**CABLE Output**) como micrófono.
3. Para recibir traducción, envía el altavoz de Zoom al extremo de reproducción del segundo cable. En Voice Bridge, selecciona ese circuito como entrada de reunión y el idioma de escucha. Para escuchar el audio original, conserva los auriculares como altavoz de Zoom.
4. Pulsa **Start Zoom** en Voice Bridge y usa la prueba de micrófono de Zoom para verificar la salida. Al terminar pulsa **Stop Zoom audio** y restaura los dispositivos habituales en Zoom.

El host de Windows abre las rutas de audio seleccionadas. El motor local intercambia audio y traducciones con Soniox. El recorrido de transcripción visible usa un token temporal para enviar directamente el audio del micrófono a Soniox. [Arquitectura](architecture.md)

Si se dañan las preferencias de dispositivos de Zoom, puedes seguir transcribiendo con la clave y los idiomas guardados. Revisa los dispositivos en **Settings** y **Zoom** antes de iniciar el audio de la reunión.

