# Voz en Windows

![Ruta de traducción de voz en Windows con Zoom como ejemplo](assets/arquitectura.png)

**Preview** reproduce la traducción en los auriculares. **Meetings** admite traducir solo el audio saliente o entrante con un cable virtual. La traducción simultánea usa un cable independiente por sentido.

| Componente | Responsabilidad |
| --- | --- |
| [Interfaz React](../desktop/ui/src/App.tsx) | Navegación, estados de sesión, dispositivos, idiomas y credenciales. El modo de desarrollo usa el motor local de Windows y el modo demo usa datos de prueba. |
| [Escritorio Tauri](../desktop/ui/src-tauri/src/main.rs) | Acepta operaciones tipadas desde la ventana local y controla las sesiones de audio en Rust. |
| [Host de audio](../audio-host/src/main.rs) | Enumera dispositivos de Windows, captura el micrófono y reproduce PCM de 48 kHz en el dispositivo elegido. Se conecta al motor por WebSocket de loopback. |
| [Motor Rust](../src/main.rs) | Separa las rutas de salida y entrada. El [relay](../src/relay.rs) aplica los idiomas activos y el [cliente de Soniox](../src/soniox.rs) gestiona transcripción, traducción y voz sintetizada. |

En la instalación nativa el motor se ejecuta como proceso local. Docker Compose es una alternativa para alojar el motor. El acceso a los dispositivos de Windows sigue a cargo del host. Las claves de proyecto y organización y los ajustes del traductor pertenecen al perfil del usuario de Windows.

La figura resume las rutas de audio. **Zoom** corresponde a **Meetings** en la interfaz. El motor nativo guarda los eventos de texto de ambas rutas en un único JSONL por sesión bajo el perfil local de Windows. La ventana independiente **History** abre y descarga archivos desde un IPC limitado al historial. En desarrollo, el navegador usa el puente local. [Uso y formato del registro](tutorial.md#consultar-transcripciones)
