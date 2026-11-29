# Traducir una conversación

Instala Voice Bridge con el [paquete de Windows](../README.md#instalación-en-windows). Para usar voz real necesitas un micrófono, auriculares, conexión a internet y una clave de proyecto de Soniox con transcripción en tiempo real. El proveedor mide el consumo de sus API.

Voice Bridge abre **Meetings** por defecto. En la barra superior, la cámara abre **Meetings**, los auriculares abren **Preview** y el engranaje abre **Settings**. Junto al título, **Documents → History** abre el historial de transcripciones. En Windows, **Settings** y **History** se abren en ventanas independientes que puedes mover desde el encabezado. En el navegador se abren como diálogos. Usa **Esc** o el botón de cerrar para volver a la pantalla que estabas usando.

## Escuchar una traducción

**Preview** y **Meetings** usan el nombre completo del dispositivo que muestra Windows. Si dos dispositivos tienen exactamente el mismo nombre, cambia el nombre de uno en Windows y actualiza la lista en Voice Bridge.

1. En **Settings**, selecciona **Microphone** y **Headphones**. Estos dispositivos se usan tanto en **Preview** como en **Meetings**. En **Preview**, configura **I speak** como español y **Translate my voice to** como inglés.
2. Pulsa el botón de reproducción junto al idioma de destino, pronuncia una frase corta y escucha el resultado. Pulsa el botón de detener antes de cambiar a la ruta de reunión.
3. En **Settings** puedes seleccionar una voz de salida de tu proyecto. Pulsa **+** junto a **Soniox outgoing voice** para abrir **Clone voice** y grabar o cargar una muestra. La clave de organización sirve para consultar el saldo.

## Usar audio traducido en reuniones

La pestaña **Meetings** funciona con aplicaciones que permiten elegir dispositivos de audio virtuales como micrófono o altavoz. Los pasos siguientes usan Zoom como ejemplo. Busca las opciones equivalentes en la plataforma que utilices.

1. Para traducir simultáneamente tu voz y la de los demás necesitas dos cables independientes. Instala **VB-CABLE** y **Hi-Fi Cable** por separado con los asistentes oficiales de [VB-Audio](https://vb-audio.com/Cable/). Reinicia Windows cuando terminen. Configura la salida virtual a **48 kHz**. Si usas Hi-Fi Cable, configura sus extremos **Input** y **Output** a **48 kHz** y déjalo en paso directo, sin activar ASIO Bridge.
2. En **Settings**, selecciona el micrófono y los auriculares físicos. Debajo del micrófono, elige el extremo de reproducción del cable de salida en **Send my voice via** (por ejemplo, **CABLE Input**). En **Zoom Workplace**, elige el extremo de grabación de ese mismo cable (**CABLE Output**) como micrófono.
3. Para recibir traducción con Hi-Fi Cable, selecciona **Hi-Fi Cable Output** en **Settings → Receive meeting audio via** y **Hi-Fi Cable Input** como altavoz en Zoom. Elige **Spanish** en **Meetings → Hear others in** para oír a los participantes en español por tus auriculares. Si solo dispones de un cable y seleccionas su **Output** para recibir, **Send my voice via** cambia a **Meeting app microphone**. En ese caso, selecciona tu micrófono físico en Zoom para que los demás escuchen tu voz original. Con **Original audio**, selecciona los auriculares como altavoz de Zoom.
4. En **Meetings**, elige los idiomas y pulsa el botón de reproducción. Para comprobar tu voz traducida, usa la prueba de micrófono de Zoom. Para comprobar la traducción entrante, pídele a otro participante que hable y escucha la traducción en tus auriculares. Al terminar pulsa el botón de detener y restaura los dispositivos habituales en Zoom.

Con **Hear others in → Spanish**, Voice Bridge detecta el idioma de cada intervención. Si un participante habla portugués y otro inglés, oirás ambas traducciones en español. Voice Bridge asigna 15 voces predefinidas de Soniox por orden de detección y reutiliza la voz asignada cada vez que el motor reconoce al mismo hablante dentro de la sesión de escucha. Si Soniox no identifica al hablante o se agotan las voces, se usa la voz predeterminada. Como Zoom entrega una mezcla de audio, las voces pueden confundirse cuando varias personas hablan a la vez. El audio que ya está en español se conserva en su voz original en los turnos que no requieren traducción. Con la traducción de entrada activa, el motor espera a que Soniox confirme el idioma y finalice el turno. La ruta entrante solicita a Soniox un máximo de 500 ms para detectar el fin del habla. El retraso total también incluye el reconocimiento, la red y la reproducción. Para escuchar directamente por Zoom, selecciona **Original audio** y los auriculares como altavoz de Zoom.

Todos los participantes de Zoom reciben el mismo audio de tu micrófono virtual. Si eliges **Translate my voice to → English**, todos oyen tu voz traducida al inglés.

Al abrir **Meetings** con el motor de Windows, aparece una franja negra en la parte superior del monitor de Voice Bridge. Pasa el puntero sobre ella o enfócala con el teclado para desplegar la barra. Al retirar el puntero, la barra espera al menos tres segundos antes de plegarse. Si haces clic fuera de la barra, se pliega en ese momento. Puedes cambiar allí los idiomas de envío y escucha, y pulsar **Start** cuando indique **Ready**. En la app de escritorio, al iniciar el audio se oculta la ventana principal. **Stop** detiene el audio y deja la barra lista para volver a iniciar. Pulsa **X** a la izquierda del estado para cerrar la barra y volver a la ventana principal.

Durante una reunión activa, pulsa y suelta **Ctrl derecho** por sí solo para alternar entre el idioma que hablas y el último idioma de traducción elegido. Por ejemplo, si hablas español y cambias el destino de inglés a portugués, el atajo pasa de portugués a español y vuelve a portugués. En Windows funciona con la barra plegada y con otra aplicación en primer plano. En la demo web, la pestaña debe tener el foco. La app recuerda el idioma al que volver mientras está abierta.

Al pulsar **Start**, la barra muestra **Starting…** hasta que se abre el audio y luego **Live**. Si falla el inicio o se pierde la conexión, muestra **Stopped** con el mensaje del motor o del dispositivo. Pasa el cursor sobre el mensaje si termina en puntos suspensivos. Corrige la causa indicada y pulsa **Start** para reintentar.

Si el audio se detiene, vuelve a la ventana principal y revisa el mensaje inferior. Si termina en puntos suspensivos, pasa el cursor sobre el texto para leerlo completo. **Audio capture failed** señala la entrada seleccionada en Voice Bridge y **Audio playback failed** señala la salida. Si el mensaje indica que terminó la conexión con el motor de audio local, pulsa **Start** para volver a conectarte.

Si Voice Bridge indica que la autoridad del certificado de Soniox no es de confianza, revisa la política de inspección TLS de la red con quien la administra. El motor valida los certificados de Soniox antes de transmitir audio.

El host de Windows abre las rutas de audio seleccionadas. El motor local intercambia audio y traducciones con Soniox. [Arquitectura](architecture.md)

Si se dañan las preferencias de dispositivos de Zoom, puedes volver a elegir los dispositivos en **Settings** y **Meetings** con la clave y los idiomas guardados.

## Consultar transcripciones

Al iniciar **Meetings** con el motor nativo de Windows, Voice Bridge guarda automáticamente el texto de la sesión. Esto también se aplica al inicio desde la barra flotante. Avisa a los participantes antes de empezar. Abre **Documents → History** y elige una sesión para leerla en la misma ventana de History. Usa la flecha del encabezado para volver a la lista o el icono de descarga para guardar una copia del archivo JSONL. El visor es de solo lectura.

Voice Bridge guarda la transcripción y la traducción final de las rutas que procesa con Soniox, además de la dirección, el hablante cuando está identificado, la voz sintetizada y el fin de la síntesis. El visor agrupa el original y su traducción por `segment_id`, aunque haya otros eventos intercalados. Los eventos de fin de síntesis solo aparecen en el JSONL. Cada fila muestra la fecha local (`yyyy-mm-dd hh:mm:ss`), el código de idioma si está disponible y la etiqueta del hablante. **You** identifica tu voz. **Voice 1**, **Voice 2** y las siguientes etiquetas se asignan por orden de detección en cada sesión. No guarda audio. Los tramos de audio directo que pasan sin transcribirse quedan fuera del historial.

El motor nativo guarda un archivo `.jsonl` por sesión en `%LOCALAPPDATA%\CodexVoiceBridge\native-settings\transcripts`. Cada línea contiene un evento con `timestamp_utc` en formato `yyyy-mm-dd hh:mm:ss` y `at_ms` en milisegundos desde el inicio de la época Unix. Para investigar una repetición, compara los eventos `original`, `translation` y `synthesis_complete` de la misma dirección por `seq` y agrúpalos por `session_id` y `segment_id`. `synthesis_complete` indica que el motor terminó de emitir la síntesis. Puedes compartir el archivo de una sesión si tienes permiso para compartir lo que se dijo. Los archivos permanecen en tu perfil hasta que los borres. El historial muestra hasta 50 sesiones y cada archivo admite hasta 8 MiB.

Cada evento requiere `schema_version` (actualmente `1`), `session_id` (nombre del archivo sin extensión), `seq` (orden de escritura, consecutivo desde `1`) y `segment_id` (entero positivo dentro de la sesión). Para analizar una sesión, ordena por `seq` y relaciona eventos por `session_id` y `segment_id`. Una traducción y su fin de síntesis comparten el identificador. El original comparte ese identificador cuando el mismo límite de reconocimiento contiene un único fragmento original y una única traducción del mismo hablante registrado. Si el motor no puede establecer la relación, usa identificadores distintos. El visor y la descarga requieren este esquema.

