[CmdletBinding()]
param([string]$AudioHostProject, [string]$NsisCompiler)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (!$AudioHostProject) { $AudioHostProject = Join-Path $root 'audio-host' }
$target = 'x86_64-pc-windows-msvc'
$dist = Join-Path $root 'target/distribution'
$stage = Join-Path $dist ('stage-' + [guid]::NewGuid().ToString('N'))
$archive = Join-Path $dist 'VoiceBridge-Windows-x64.zip'

function Build-BridgeComponent([string]$Manifest, [string]$BuildDirectory, [string]$Binary, [string]$Features) {
    $buildArgs = @('build', '--manifest-path', $Manifest, '--locked', '--release', '--target-dir', $BuildDirectory)
    if ($Features) { $buildArgs += @('--features', $Features) }
    & cargo @buildArgs | Out-Host
    if ($LASTEXITCODE) { throw "Failed to build $Binary." }
    return (Join-Path $BuildDirectory "release/$Binary.exe")
}

function Copy-DependencyNotices([string[]]$Manifests, [string]$Destination) {
    [void][IO.Directory]::CreateDirectory($Destination)
    $notices = [ordered]@{}
    foreach ($manifest in $Manifests) {
        $raw = & cargo metadata --locked --offline --format-version 1 --filter-platform $target --manifest-path $manifest
        if ($LASTEXITCODE) { throw 'Failed to inventory bundled dependencies.' }
        $metadata = ($raw -join "`n") | ConvertFrom-Json
        foreach ($package in $metadata.packages | Where-Object { $_.source }) {
            $id = "$($package.name)-$($package.version)"
            if ($notices.Contains($id)) { continue }
            $packageRoot = Split-Path $package.manifest_path -Parent
            $files = @(Get-ChildItem -LiteralPath $packageRoot -File |
                Where-Object { $_.Name -match '^(licen[cs]e|copying|notice)([._-]|$)' })
            if ($package.license_file) {
                $file = Get-Item -LiteralPath (Join-Path $packageRoot $package.license_file)
                if ($file.FullName -notin $files.FullName) { $files += $file }
            }
            if ($files.Count) {
                $folder = Join-Path $Destination $id
                [void][IO.Directory]::CreateDirectory($folder)
                foreach ($file in $files) { Copy-Item -LiteralPath $file.FullName -Destination $folder }
            }
            $notices[$id] = if ($package.license) { $package.license } else { $package.license_file }
        }
    }
    $notices.Keys | Sort-Object | ForEach-Object { "$_ $($notices[$_])" } |
        Set-Content -LiteralPath (Join-Path $Destination 'dependencies.txt') -Encoding UTF8
    Copy-Item -LiteralPath (Join-Path $root 'desktop/assets/licenses/lucide-LICENSE.txt') -Destination $Destination
}

function Copy-UiNotices([string]$Ui, [string]$Destination) {
    Push-Location $Ui
    try {
        $inventory = & npm.cmd query '.prod:not(:root)'
        if ($LASTEXITCODE) { throw 'Failed to inventory bundled UI dependencies. Run npm ci in desktop/ui.' }
    } finally { Pop-Location }

    foreach ($package in (($inventory -join [Environment]::NewLine) | ConvertFrom-Json)) {
        $dependency = $package.path
        $files = @(Get-ChildItem -LiteralPath $dependency -File |
            Where-Object { $_.Name -match '^(licen[cs]e|copying|notice)([._-]|$)' })
        if (!$files.Count) { continue }
        $metadata = Get-Content -LiteralPath (Join-Path $dependency 'package.json') -Raw | ConvertFrom-Json
        $name = "$($metadata.name)-$($metadata.version)" -replace '[^a-zA-Z0-9._-]', '_'
        $folder = Join-Path $Destination "npm/$name"
        [void][IO.Directory]::CreateDirectory($folder)
        $files | Copy-Item -Destination $folder
    }
}

$ui = Join-Path $root 'desktop/ui'
$uiManifest = Join-Path $ui 'src-tauri/Cargo.toml'
$manifests = @((Join-Path $root 'Cargo.toml'), (Join-Path $AudioHostProject 'Cargo.toml'))
if (!$NsisCompiler) {
    $command = Get-Command makensis.exe -ErrorAction SilentlyContinue
    if ($command) { $NsisCompiler = $command.Source }
    else { $NsisCompiler = Join-Path $env:LOCALAPPDATA 'tauri/NSIS/makensis.exe' }
}
if (!(Test-Path -LiteralPath $NsisCompiler -PathType Leaf)) {
    throw 'Install NSIS 3 on Windows or pass -NsisCompiler with the path to makensis.exe.'
}
$compiler = & rustc -vV
if ($LASTEXITCODE -or "host: $target" -notin $compiler) {
    throw 'Build this package with an x86_64-pc-windows-msvc Rust toolchain.'
}
foreach ($manifest in ($manifests + $uiManifest)) {
    if (!(Test-Path -LiteralPath $manifest -PathType Leaf)) { throw "Cargo manifest not found: $manifest" }
}

try {
    $bin = Join-Path $stage 'bin'
    $scripts = Join-Path $stage 'scripts'
    [void][IO.Directory]::CreateDirectory($bin)
    [void][IO.Directory]::CreateDirectory($scripts)
    $components = @('soniox-bridge', 'zoom-host-bridge')
    $directories = @((Join-Path $root 'target'), (Join-Path $root 'target/package-host'))
    for ($i = 0; $i -lt $components.Count; $i++) {
        $binary = Build-BridgeComponent $manifests[$i] $directories[$i] $components[$i]
        Copy-Item -LiteralPath $binary -Destination $bin
    }
    Push-Location $ui
    try {
        & npm.cmd run build | Out-Host
        if ($LASTEXITCODE) { throw 'Failed to build Voice Bridge. Run npm ci in desktop/ui.' }
    } finally { Pop-Location }
    $desktop = Build-BridgeComponent $uiManifest (Join-Path $ui 'src-tauri/target') 'soniox-voice-bridge-ui' 'tauri/custom-protocol'
    Copy-Item -LiteralPath $desktop -Destination $bin
    foreach ($file in @('setup.cmd', 'setup.ps1', 'README.md', 'LICENSE')) {
        Copy-Item -LiteralPath (Join-Path $root $file) -Destination $stage
    }
    & (Join-Path $PSScriptRoot 'copy-package-docs.ps1') -SourceRoot $root -Destination $stage
    foreach ($file in @('uninstall.ps1', 'setup-cables.ps1', 'native-settings.ps1', 'set-key.ps1', 'start-audio.ps1')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $scripts
    }
    $licenses = Join-Path $stage 'licenses'
    Copy-DependencyNotices ($manifests + $uiManifest) $licenses
    Copy-UiNotices $ui $licenses
    $pending = Join-Path $dist ('bridge-' + [guid]::NewGuid().ToString('N') + '.zip')
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $pending)
    $installer = Join-Path $dist 'VoiceBridge-Setup-x64.exe'
    $pendingInstaller = Join-Path $dist ('setup-' + [guid]::NewGuid().ToString('N') + '.exe')
    & $NsisCompiler '/V2' "/DPAYLOAD=$stage" "/DINSTALLER=$pendingInstaller" (Join-Path $PSScriptRoot 'voice-installer.nsi')
    if ($LASTEXITCODE -or !(Test-Path -LiteralPath $pendingInstaller -PathType Leaf)) { throw 'Failed to create the Windows installer.' }
    Move-Item -LiteralPath $pendingInstaller -Destination $installer -Force
    Get-Item -LiteralPath $installer
    Move-Item -LiteralPath $pending -Destination $archive -Force
    Get-Item -LiteralPath $archive
} finally {
    if ([IO.Directory]::Exists($stage)) {
        $resolved = (Get-Item -LiteralPath $stage).FullName
        if ((Split-Path $resolved -Parent) -eq (Get-Item -LiteralPath $dist).FullName) {
            [IO.Directory]::Delete($resolved, $true)
        }
    }
    if ($pending) { [IO.File]::Delete($pending) }
    if ($pendingInstaller) { [IO.File]::Delete($pendingInstaller) }
}
