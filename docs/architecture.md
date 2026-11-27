# Voz en Windows

![Rutas de transcripción del micrófono y traducción de audio](assets/arquitectura.png)

La pestaña **Transcription** muestra lo que dice el micrófono. **Preview** reproduce la traducción en los auriculares. **Zoom** usa uno o dos pares de cables virtuales para intercambiar audio con la reunión.

| Componente | Responsabilidad |
| --- | --- |
| [Interfaz React](../desktop/ui/src/App.tsx) | Navegación, estados de sesión, dispositivos, idiomas y credenciales. El modo de desarrollo permite explorar los controles con datos de prueba. |
| [Transcripción](../desktop/ui/src/speech.ts) | Solicita permiso para el micrófono, obtiene un token temporal y procesa resultados provisionales y finales de Soniox. |
| [Escritorio Tauri](../desktop/ui/src-tauri/src/main.rs) | Acepta operaciones tipadas desde la ventana local y controla las sesiones de audio en Rust. |
| [Host de audio](../audio-host/src/main.rs) | Enumera dispositivos de Windows, captura el micrófono y reproduce PCM de 48 kHz en el dispositivo elegido. Se conecta al motor por WebSocket de loopback. |
| [Motor Rust](../src/main.rs) | Separa las rutas de salida y entrada. El [relay](../src/relay.rs) aplica los idiomas activos y el [cliente de Soniox](../src/soniox.rs) gestiona transcripción, traducción y voz sintetizada. |

En la instalación nativa el motor se ejecuta como proceso local. Docker Compose es una alternativa para alojar el motor. El acceso a los dispositivos de Windows sigue a cargo del host. El texto en la pestaña Transcription se mantiene en memoria mientras está abierta. Las claves de proyecto y organización y los ajustes del traductor pertenecen al perfil del usuario de Windows.

