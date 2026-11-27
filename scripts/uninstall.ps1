[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$expected = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\VoiceBridge'
if ($root -ne [IO.Path]::GetFullPath($expected)) { throw 'Run the installed Voice Bridge uninstaller.' }
if ((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected linked install directory.' }
$running = Get-Process -Name 'soniox-voice-bridge-ui','soniox-bridge','zoom-host-bridge' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase) }
if ($running) { throw 'Close Voice Bridge before uninstalling.' }

$manifest = Join-Path $root 'install-files.json'
$files = @(Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json) + 'install-files.json'
$directories = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
$validated = foreach ($file in $files) {
    if ([string]::IsNullOrWhiteSpace($file) -or [IO.Path]::IsPathRooted($file) -or $file -match '(^|[\\/])\.\.?([\\/]|$)|:') {
        throw 'Invalid Voice Bridge installation manifest.'
    }
    $path = [IO.Path]::GetFullPath((Join-Path $root $file))
    if (!$path.StartsWith($root + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid installed file path.' }
    $cursor = $path
    while ($cursor -ne $root) {
        $item = Get-Item -LiteralPath $cursor -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected linked installation file.' }
        $cursor = Split-Path -Parent $cursor
        [void]$directories.Add($cursor)
    }
    $path
}
foreach ($path in $validated) {
    if ([IO.File]::Exists($path)) { [IO.File]::Delete($path) }
}
foreach ($dir in ($directories | Sort-Object Length -Descending)) {
    if ([IO.Directory]::Exists($dir) -and !(Get-ChildItem -LiteralPath $dir -Force)) {
        [IO.Directory]::Delete($dir)
    }
}
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Voice Bridge.lnk'
if ([IO.File]::Exists($shortcut)) {
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
    if ($link.TargetPath -eq (Join-Path $root 'bin\soniox-voice-bridge-ui.exe')) { [IO.File]::Delete($shortcut) }
}
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\jgangini.VoiceBridge'
if ((Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).InstallLocation -eq $root) {
    Remove-Item -LiteralPath $key
}
