$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'native-settings.ps1')

$fixture = Join-Path ([IO.Path]::GetTempPath()) ('voice-bridge-settings-' + [guid]::NewGuid().ToString('N'))
$previousLocal = $env:LOCALAPPDATA
$previousProject = $env:SONIOX_BRIDGE_ROOT
try {
    $env:LOCALAPPDATA = Join-Path $fixture 'user'
    $env:SONIOX_BRIDGE_ROOT = $null
    $install = Join-Path $env:LOCALAPPDATA 'Programs/VoiceBridge'
    $legacy = Join-Path $env:LOCALAPPDATA 'Programs/SonioxVoiceBridge/.secrets'
    [void][IO.Directory]::CreateDirectory($legacy)
    $legacyProfile = Join-Path (Split-Path $legacy -Parent) 'DockerProject.txt'
    $dockerProject = Join-Path $fixture 'old Docker project'
    [void][IO.Directory]::CreateDirectory((Join-Path $dockerProject 'scripts'))
    foreach ($entry in 'compose.yaml','scripts/set-key.ps1','scripts/start-audio.ps1') {
        [IO.File]::WriteAllText((Join-Path $dockerProject $entry), '# migration fixture')
    }
    [IO.File]::WriteAllText($legacyProfile, $dockerProject + [Environment]::NewLine)
    if ((Get-BridgePreviousDockerProject $install $env:LOCALAPPDATA) -cne $dockerProject) {
        throw 'The first upgrade lost the combined application Docker project.'
    }
    [void][IO.Directory]::CreateDirectory($install)
    if (Get-BridgePreviousDockerProject $install $env:LOCALAPPDATA) {
        throw 'An existing native installation must keep its profile on upgrade.'
    }
    $currentProfile = Join-Path $install 'DockerProject.txt'
    $currentProject = Join-Path $fixture 'new Docker project'
    [IO.File]::WriteAllText($currentProfile, $currentProject)
    if ((Get-BridgePreviousDockerProject $install $env:LOCALAPPDATA) -cne $currentProject) {
        throw 'The current Docker profile must take precedence.'
    }
    [IO.File]::Delete($currentProfile)
    [IO.File]::WriteAllText((Join-Path $legacy 'soniox.key'), 'test-native-project-key')
    [IO.File]::WriteAllText((Join-Path $legacy 'languages.json'), '{}')

    [IO.File]::WriteAllText((Join-Path $legacy 'openai.key'), 'board-only-fixture')
    Initialize-BridgeNativeSettings $install $env:LOCALAPPDATA
    $native = Get-BridgeNativeSettingsDirectory
    $key = Join-Path $native 'soniox.key'
    if ([IO.File]::ReadAllText($key) -cne 'test-native-project-key' -or ![IO.File]::Exists((Join-Path $native 'languages.json'))) {
        throw 'The native settings were not migrated.'
    }
    if (![IO.File]::Exists((Join-Path $legacy 'soniox.key')) -or [IO.File]::Exists((Join-Path $native 'openai.key'))) {
        throw 'Migration must keep the original configuration and copy only Voice settings.'
    }

    $development = Join-Path $fixture 'development'
    $developmentScripts = Join-Path $development 'scripts'
    $developmentSecrets = Join-Path $development '.secrets'
    [void][IO.Directory]::CreateDirectory($developmentScripts)
    [void][IO.Directory]::CreateDirectory($developmentSecrets)
    foreach ($script in 'native-settings.ps1', 'set-key.ps1') {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $script) -Destination $developmentScripts
    }
    $writer = Join-Path $developmentScripts 'set-key.ps1'
    $shell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
    'next-fixture-key' | & $shell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $writer -NativeSettings -FromStdin
    if ($LASTEXITCODE -or [IO.File]::ReadAllText($key) -cne 'next-fixture-key') { throw 'The native key did not rotate.' }

    [void][IO.Directory]::CreateDirectory($legacy)
    [IO.File]::WriteAllText((Join-Path $legacy 'soniox.key'), 'old-key-should-stay-unused')
    Initialize-BridgeNativeSettings $install $env:LOCALAPPDATA
    if ([IO.File]::ReadAllText($key) -cne 'next-fixture-key') { throw 'An upgrade overwrote the current native key.' }
    [IO.File]::Delete($key)
    Initialize-BridgeNativeSettings $install $env:LOCALAPPDATA
    if ([IO.File]::Exists($key)) { throw 'The removed key reappeared.' }

    'development-fixture' | & $shell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $writer -FromStdin
    if ($LASTEXITCODE -or [IO.File]::Exists($key) -or [IO.File]::ReadAllText((Join-Path $developmentSecrets 'soniox.key')) -cne 'development-fixture') {
        throw 'Development credentials did not remain separate from the installed credentials.'
    }
    Write-Host 'Native migration, upgrade, rotation, removal and explicit project settings passed.'
} finally {
    $env:LOCALAPPDATA = $previousLocal
    $env:SONIOX_BRIDGE_ROOT = $previousProject
    if (Test-Path -LiteralPath $fixture) {
        $directory = Get-Item -LiteralPath $fixture
        if ($directory.Parent.FullName -eq (Get-Item -LiteralPath ([IO.Path]::GetTempPath())).FullName) {
            Remove-Item -LiteralPath $directory.FullName -Recurse -Force
        }
    }
}
