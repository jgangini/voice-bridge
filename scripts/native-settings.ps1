function Get-BridgeNativeSettingsDirectory([string]$LocalAppData = $env:LOCALAPPDATA) {
    if ([string]::IsNullOrWhiteSpace($LocalAppData) -or ![IO.Path]::IsPathRooted($LocalAppData)) {
        throw 'Could not find the Windows local app data folder.'
    }
    Join-Path $LocalAppData 'CodexVoiceBridge/native-settings'
}

function Get-BridgePreviousDockerProject([string]$InstallRoot, [string]$LocalAppData) {
    $previous = if ([IO.Directory]::Exists($InstallRoot)) { $InstallRoot } else { Join-Path $LocalAppData 'Programs/SonioxVoiceBridge' }
    $profile = Join-Path $previous 'DockerProject.txt'
    if (![IO.File]::Exists($profile)) { return }
    foreach ($path in $previous, $profile) {
        if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw 'Unexpected linked Docker profile.'
        }
    }
    $project = [IO.File]::ReadAllText($profile).Trim()
    if (![IO.Path]::IsPathRooted($project)) { throw 'The saved Docker project path must be absolute.' }
    return $project
}

function Protect-KeyFile([string]$Path) {
    $acl = [Security.AccessControl.FileSecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    foreach ($principal in @($currentUser, $system)) {
        $acl.SetAccessRule([Security.AccessControl.FileSystemAccessRule]::new($principal, 'FullControl', 'Allow'))
    }
    $file = [IO.FileInfo]::new($Path)
    if ($PSVersionTable.PSEdition -eq 'Core') {
        [IO.FileSystemAclExtensions]::SetAccessControl($file, $acl)
    } else {
        $file.SetAccessControl($acl)
    }
}

function Initialize-BridgeNativeSettings([string]$InstallRoot, [string]$LocalAppData) {
    $destination = Get-BridgeNativeSettingsDirectory $LocalAppData
    $parent = Split-Path $destination -Parent
    $item = Get-Item -LiteralPath $destination -Force -ErrorAction SilentlyContinue
    if ($item) {
        if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Voice Bridge settings must be in a regular local directory.'
        }
        return
    }

    $roots = @($InstallRoot, (Join-Path $LocalAppData 'Programs/SonioxVoiceBridge')) | Select-Object -Unique
    [void][IO.Directory]::CreateDirectory($parent)
    $stage = Join-Path $parent ('native-migration-' + [guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($stage)
    try {
        foreach ($root in $roots) {
            $legacy = Join-Path $root '.secrets'
            foreach ($candidate in $root, $legacy) {
                $item = Get-Item -LiteralPath $candidate -Force -ErrorAction SilentlyContinue
                if ($item -and (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint))) {
                    throw 'Unexpected linked or invalid legacy settings directory.'
                }
            }
            foreach ($name in 'soniox.key', 'languages.json', 'outgoing-voice', 'soniox-ca.der') {
                $from = Get-Item -LiteralPath (Join-Path $legacy $name) -Force -ErrorAction SilentlyContinue
                if (!$from) { continue }
                if ($from.PSIsContainer -or ($from.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                    throw 'Unexpected linked or invalid legacy settings file.'
                }
                $to = Join-Path $stage $name
                if ([IO.File]::Exists($to)) { continue }
                [IO.File]::Open($to, 'CreateNew', 'Write', 'None').Dispose()
                Protect-KeyFile $to
                $inputFile = [IO.File]::OpenRead($from.FullName)
                try {
                    $outputFile = [IO.File]::OpenWrite($to)
                    try { $inputFile.CopyTo($outputFile) } finally { $outputFile.Dispose() }
                } finally { $inputFile.Dispose() }
            }
        }
        [IO.Directory]::Move($stage, $destination)
    } finally {
        if ([IO.Directory]::Exists($stage) -and (Get-Item -LiteralPath $stage).Parent.FullName -eq (Get-Item -LiteralPath $parent).FullName) {
            Remove-Item -LiteralPath $stage -Recurse -Force
        }
    }
}
