# Compilar y verificar

Usa Windows x64, Node.js compatible con [package.json](../desktop/ui/package.json), Rust MSVC estable compatible con edición 2024, Visual Studio Build Tools con C++ y WebView2.

```powershell
cd desktop/ui
npm ci
npm run typecheck
npm test
npm run build
cd ../..
cargo test --locked
cargo test --locked --manifest-path audio-host/Cargo.toml
cargo test --locked --manifest-path desktop/ui/src-tauri/Cargo.toml
./scripts/build-package.ps1
```

Desde `desktop/ui`, usa `npm run tauri dev` para probar la transcripción con el micrófono y Soniox. La ventana usa la misma política de conexiones que el servidor de desarrollo. Para explorar la demo de navegador con datos ficticios, usa `npm run dev`.

El paquete de Windows reúne la interfaz Tauri, el motor y el host compilados desde estos tres manifiestos. Tanto el ZIP como el EXE incluyen la documentación del índice de Git. Si cambias una guía, prepara esa versión con `git add` antes de empaquetar. Al compilar desde un archivo fuente sin índice, el empaquetador usa una lista de guías e imágenes públicas. Ejecuta `./scripts/test-package-docs.ps1` para comprobar ambos recorridos con archivos ficticios.

Extrae el ZIP y ejecuta `./setup.ps1 -CheckOnly` antes de instalar. El instalador también admite `-NoLaunch` y la configuración opcional de cables para Zoom.

Para una prueba de extremo a extremo usa el [tutorial de micrófono y Zoom](tutorial.md). Las pruebas automatizadas verifican la trama PCM, los estados de la interfaz y el ciclo de la transcripción con entradas controladas. El reconocimiento en vivo, la traducción del proveedor y la calidad de los dispositivos se comprueban con una clave y audio reales.


Para comprobar el instalador sin instalar la aplicación, ejecuta `VoiceBridge-Setup-x64.exe /S /CHECKONLY`. Para probar la migración de ajustes con datos ficticios, ejecuta `./scripts/test-native-settings.ps1`. En la primera actualización desde la aplicación combinada, el instalador recupera la ruta del proyecto Docker anterior. En actualizaciones posteriores conserva el perfil que ya usa Voice Bridge. El desinstalador conserva los archivos de usuario y permite mantener la pizarra instalada.
