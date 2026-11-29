<p align="center">
  <img src="docs/assets/portada.png" width="224" alt="Micrófono con dos cápsulas unidas por una onda de voz">
</p>

<h3 align="center">Voice Bridge</h3>

<p align="center">Escucha tu voz traducida y traduce reuniones en tiempo real desde Windows.</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/Licencia-MIT-165D63?style=flat-square" alt="Licencia MIT del código propio"></a>
  <a href="docs/tutorial.md"><img src="https://img.shields.io/badge/Plataforma-Windows-245D83?style=flat-square" alt="Windows"></a>
</p>

<p align="center"><strong>Tecnologías</strong></p>

<p align="center">
  <a href="desktop/ui/package.json"><img src="https://img.shields.io/badge/React%20%2B%20TypeScript-Web-245D83?style=flat-square" alt="React y TypeScript"></a>
  <a href="desktop/ui/src-tauri/Cargo.toml"><img src="https://img.shields.io/badge/Rust%20%2B%20Tauri-Escritorio-245D83?style=flat-square" alt="Rust y Tauri"></a>
  <a href="docs/architecture.md"><img src="https://img.shields.io/badge/Soniox-Voz-245D83?style=flat-square" alt="Soniox para transcripción y traducción"></a>
</p>

<p align="center">
  <a href="#instalación-en-windows">Inicio rápido</a> ·
  <a href="docs/tutorial.md">Traducción en reuniones</a> ·
  <a href="docs/architecture.md">Arquitectura</a> ·
  <a href="docs/testing.md">Pruebas</a>
</p>

## Instalación en Windows

Descarga [VoiceBridge-Setup-x64.exe](https://github.com/jgangini/voice-bridge/releases/latest/download/VoiceBridge-Setup-x64.exe) e instala la aplicación. Si vas a usar **Meetings** con traducción en ambos sentidos, instala **VB-CABLE** y **Hi-Fi Cable** con los asistentes oficiales de [VB-Audio](https://vb-audio.com/Cable/) en un paso aparte. Reinicia Windows después de instalar los controladores. **Preview** funciona con el micrófono y los auriculares físicos.

Abre **Voice Bridge** desde Inicio. Necesitas WebView2, un micrófono y una clave de proyecto de Soniox. Guarda tu clave en **Settings** y abre **Preview** para escuchar tu voz traducida en los auriculares. Para reuniones en Zoom, sigue la [configuración de audio de ida y vuelta](docs/tutorial.md#usar-audio-traducido-en-reuniones).

Después de una reunión, abre **Documents → History** para consultar o descargar la [transcripción en JSONL](docs/tutorial.md#consultar-transcripciones).

## Compilar desde el código

Instala las herramientas C++ de Visual Studio, Rust MSVC x64, Node.js 22.12+ de la rama 22 o Node.js 24 y el compilador NSIS de Windows.

```powershell
git clone https://github.com/jgangini/voice-bridge.git
cd voice-bridge/desktop/ui
npm ci
cd ../..
./scripts/build-package.ps1
```

Los artefactos quedan en `target/distribution/`. Con Voice Bridge instalado en Windows, ejecuta `npm run dev` desde `desktop/ui` y abre [la vista de desarrollo](http://127.0.0.1:5184/) para probar con tus dispositivos reales.

## Documentación

- [Tutorial de traducción en reuniones](docs/tutorial.md)
- [Arquitectura y rutas de audio](docs/architecture.md)
- [Compilación y pruebas](docs/testing.md)
- [Licencias de terceros](docs/third-party.md)
- [Voice Bridge Whiteboard](https://github.com/jgangini/voice-bridge-whiteboard), aplicación independiente para diagramas, gestos y vídeo.

