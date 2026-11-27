$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('voice-bridge-docs-' + [guid]::NewGuid().ToString('N'))
$repo = Join-Path $fixture 'project'
$export = Join-Path $PSScriptRoot 'copy-package-docs.ps1'
try {
    [void][IO.Directory]::CreateDirectory((Join-Path $repo 'docs/assets'))
    $public = @('architecture.md', 'assets/arquitectura.png', 'assets/portada.png', 'testing.md', 'third-party.md', 'tutorial.md')
    foreach ($name in $public) { [IO.File]::WriteAllText((Join-Path $repo "docs/$name"), 'public fixture') }
    [IO.File]::WriteAllText((Join-Path $repo 'docs/assets/ignored.private'), 'ignored fixture')
    [IO.File]::WriteAllText((Join-Path $repo '.gitignore'), '*.private')
    git init --quiet $repo
    if ($LASTEXITCODE) { throw 'Could not initialize fixture.' }
    git -C $repo add -- docs/
    if ($LASTEXITCODE) { throw 'Could not index public fixtures.' }
    [IO.File]::WriteAllText((Join-Path $repo 'docs/local notes.md'), 'untracked fixture')
    [IO.File]::WriteAllText((Join-Path $repo 'docs/tutorial.md'), 'unstaged fixture')
    $stage = Join-Path $fixture 'git stage'
    & $export -SourceRoot $repo -Destination $stage
    if ([IO.File]::ReadAllText((Join-Path $stage 'docs/tutorial.md')) -cne 'public fixture') {
        throw 'Git packaging used unreviewed working tree content.'
    }

    $archive = Join-Path $fixture 'source archive'
    [void][IO.Directory]::CreateDirectory($archive)
    Copy-Item -LiteralPath (Join-Path $repo 'docs') -Destination $archive -Recurse
    $archiveStage = Join-Path $fixture 'archive stage'
    & $export -SourceRoot $archive -Destination $archiveStage
    foreach ($output in $stage, $archiveStage) {
        $files = @(Get-ChildItem -LiteralPath $output -File -Force -Recurse)
        if ($files.Count -ne $public.Count) { throw 'The payload contains unexpected documentation.' }
        foreach ($name in $public) {
            if (![IO.File]::Exists((Join-Path $output "docs/$name"))) { throw "Missing packaged file: $name" }
        }
    }
    $linkedArchive = Join-Path $fixture 'linked archive'
    [void][IO.Directory]::CreateDirectory($linkedArchive)
    $link = New-Item -ItemType Junction -Path (Join-Path $linkedArchive 'docs') -Target (Join-Path $archive 'docs')
    try {
        $blocked = $false
        try { & $export -SourceRoot $linkedArchive -Destination (Join-Path $fixture 'linked stage') }
        catch { if ($_.Exception.Message -ne 'Expected a regular documentation directory.') { throw }; $blocked = $true }
        if (!$blocked) { throw 'A linked documentation directory was accepted.' }
    } finally { [IO.Directory]::Delete($link.FullName) }
    Write-Host 'Both documentation payloads contain only public fixtures. Linked documentation is rejected.'
} finally {
    $temp = (Get-Item -LiteralPath ([IO.Path]::GetTempPath())).FullName
    $folder = Get-Item -LiteralPath $fixture -ErrorAction SilentlyContinue
    if ($folder -and $folder.Parent.FullName -eq $temp -and $folder.Name -match '^voice-bridge-docs-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $folder.FullName -Recurse -Force
    }
}
