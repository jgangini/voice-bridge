<p align="center">
  <img src="docs/assets/portada.png" width="224" alt="Micrófono con dos cápsulas unidas por una onda de voz">
</p>

<h3 align="center">Voice Bridge</h3>

<p align="center">Transcribe tu micrófono en tiempo real, escucha tu voz traducida o envía la traducción a una reunión de Zoom.</p>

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
  <a href="docs/tutorial.md">Transcripción y Zoom</a> ·
  <a href="docs/architecture.md">Arquitectura</a> ·
  <a href="docs/testing.md">Pruebas</a>
</p>

## Instalación en Windows

Descarga el instalador x64 de la [página de versiones](https://github.com/jgangini/voice-bridge/releases) y abre **Voice Bridge** desde Inicio. Necesitas WebView2, un micrófono y una clave de proyecto de Soniox. Para transcribir, guarda tu clave en **Settings**, abre **Transcription** y pulsa **Start transcription**. Para escuchar la voz traducida, usa auriculares y la pestaña **Preview**. Solo la integración de audio con Zoom requiere cables virtuales.

## Compilar desde el código

Instala las herramientas C++ de Visual Studio, Rust MSVC x64, Node.js 22.12+ de la rama 22 o Node.js 24 y el compilador NSIS de Windows.

```powershell
git clone https://github.com/jgangini/voice-bridge.git
cd voice-bridge/desktop/ui
npm ci
cd ../..
./scripts/build-package.ps1
```

Los artefactos quedan en `target/distribution/`. Para explorar la interfaz con datos de ejemplo, ejecuta `npm run dev` desde `desktop/ui` y abre [la vista de desarrollo](http://127.0.0.1:5184/).

## Documentación

- [Tutorial de transcripción y traducción](docs/tutorial.md)
- [Arquitectura y rutas de audio](docs/architecture.md)
- [Compilación y pruebas](docs/testing.md)
- [Licencias de terceros](docs/third-party.md)
- [Voice Bridge Whiteboard](https://github.com/jgangini/voice-bridge-whiteboard), aplicación independiente para diagramas, gestos y vídeo.

