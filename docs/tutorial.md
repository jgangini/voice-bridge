# Traducir una conversación

Instala Voice Bridge con el [paquete de Windows](../README.md#instalación-en-windows). Para usar voz real necesitas un micrófono, auriculares, conexión a internet y una clave de proyecto de Soniox con transcripción en tiempo real. El proveedor mide el consumo de sus API.

En la barra superior, los auriculares abren **Preview**, la cámara abre **Meetings** y el engranaje abre **Settings**. En Windows, **Settings** flota sobre la ventana principal y puedes moverla desde el encabezado. En el navegador se abre como diálogo. Usa **Esc** o el botón de cerrar para volver a la pantalla que estabas usando.

## Escuchar una traducción

**Preview** y **Meetings** usan el nombre completo del dispositivo que muestra Windows. Si dos dispositivos tienen exactamente el mismo nombre, cambia el nombre de uno en Windows y actualiza la lista en Voice Bridge.

1. En **Settings**, selecciona **Microphone** y **Headphones**. Estos dispositivos se usan tanto en **Preview** como en **Meetings**. En **Preview**, configura **I speak** como español y **Translate my voice to** como inglés.
2. Pulsa el botón de reproducción junto al idioma de destino, pronuncia una frase corta y escucha el resultado. Pulsa el botón de detener antes de cambiar a la ruta de reunión.
3. En **Settings** puedes seleccionar una voz de salida de tu proyecto. Pulsa **+** junto a **Soniox outgoing voice** para abrir **Clone voice** y grabar o cargar una muestra. La clave de organización sirve para consultar el saldo.

## Usar audio traducido en reuniones

La pestaña **Meetings** funciona con aplicaciones que permiten elegir dispositivos VB-CABLE como micrófono o altavoz. Los pasos siguientes usan Zoom como ejemplo. Busca las opciones equivalentes en la plataforma que utilices.

1. Con un cable virtual puedes traducir en cualquiera de los dos sentidos. Para traducir simultáneamente tu voz y la de los demás necesitas dos cables independientes. Los controladores deben obtenerse del proveedor con su licencia. Configura la salida a 48 kHz en Windows.
2. En **Settings**, selecciona el micrófono y los auriculares físicos. Debajo del micrófono, elige el extremo de reproducción del cable de salida en **Send my voice via** (por ejemplo, **CABLE Input**). En **Zoom Workplace**, elige el extremo de grabación de ese mismo cable (**CABLE Output**) como micrófono.
3. Para recibir traducción, selecciona **CABLE Output** (o el **Output** del cable que quieras dedicar a la escucha) en **Settings → Receive meeting audio via**. Usa el **Input** de ese mismo cable como altavoz en Zoom y elige el idioma en **Meetings → Hear others in**. Si el cable estaba asignado a tu voz, **Send my voice via** cambia a **Meeting app microphone**. En ese caso, selecciona tu micrófono físico en Zoom para que los demás escuchen tu voz original. Voice Bridge traduce a los participantes y reproduce la traducción en tus auriculares. Con **Original audio**, selecciona los auriculares como altavoz de Zoom.
4. En **Meetings**, elige los idiomas y pulsa el botón de reproducción. Para comprobar tu voz traducida, usa la prueba de micrófono de Zoom. Para comprobar la traducción entrante, pídele a otro participante que hable y escucha la traducción en tus auriculares. Al terminar pulsa el botón de detener y restaura los dispositivos habituales en Zoom.

Al abrir **Meetings** con el motor de Windows, aparece una franja negra en la parte superior del monitor de Voice Bridge. Pasa el puntero sobre ella o enfócala con el teclado para desplegar la barra. Al retirar el puntero, la barra espera al menos tres segundos antes de plegarse. Si haces clic fuera de la barra, se pliega en ese momento. Puedes cambiar los idiomas allí y pulsar **Start** cuando indique **Ready**. En la app de escritorio, al iniciar el audio se oculta la ventana principal. La barra sigue disponible al cambiar de ventana. Pulsa **Stop** para terminar y recuperar la ventana principal.

Pulsa y suelta **Ctrl derecho** por sí solo para alternar entre tu voz original y el último idioma de traducción elegido. Por ejemplo, si hablas español y cambias el destino de inglés a portugués, el atajo pasa de portugués a español y vuelve a portugués. Funciona mientras la barra esté visible, incluso con Zoom en primer plano en Windows. En la demo web, la pestaña debe tener el foco. La app recuerda el idioma al que volver mientras está abierta.

Si la barra indica **Device busy**, cierra la aplicación que usa el dispositivo indicado en el mensaje o cambia la ruta seleccionada.

Si el audio se detiene, vuelve a la ventana principal y revisa el mensaje inferior. **Audio capture failed** señala la entrada seleccionada en Voice Bridge y **Audio playback failed** señala la salida. Si el mensaje indica que terminó la conexión con el motor de audio local, pulsa **Start** para volver a conectarte.

Si Voice Bridge indica que la autoridad del certificado de Soniox no es de confianza, revisa la política de inspección TLS de la red con quien la administra. El motor valida los certificados de Soniox antes de transmitir audio.

El host de Windows abre las rutas de audio seleccionadas. El motor local intercambia audio y traducciones con Soniox. [Arquitectura](architecture.md)

Si se dañan las preferencias de dispositivos de Zoom, puedes volver a elegir los dispositivos en **Settings** y **Meetings** con la clave y los idiomas guardados.

