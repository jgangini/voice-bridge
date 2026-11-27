param(
    [Parameter(Mandatory)][string]$SourceRoot,
    [Parameter(Mandatory)][string]$Destination
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath (Join-Path $SourceRoot '.git')) {
    $encoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        $entries = @(git -C $SourceRoot -c core.quotePath=false ls-files --stage -- docs/)
        if ($LASTEXITCODE -or !$entries.Count) { throw 'Could not inventory tracked documentation.' }
        $files = foreach ($entry in $entries) {
            if ($entry -notmatch '^100(?:644|755) [0-9a-f]+ 0\t(docs/.+)$') {
                throw 'Documentation must consist of regular tracked files without merge conflicts.'
            }
            $Matches[1]
        }
        $prefix = [IO.Path]::GetFullPath($Destination).Replace('\', '/') + '/'
        git -C $SourceRoot checkout-index "--prefix=$prefix" -- $files
        if ($LASTEXITCODE) { throw 'Could not export documentation from the Git index.' }
    } finally { [Console]::OutputEncoding = $encoding }
    return
}

# GitHub source archives omit the index. Ship only the documented public files.
foreach ($directory in 'docs', 'docs/assets') {
    $item = Get-Item -LiteralPath (Join-Path $SourceRoot $directory) -Force
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected a regular documentation directory.'
    }
}
foreach ($file in 'architecture.md', 'assets/arquitectura.png', 'assets/portada.png', 'testing.md', 'third-party.md', 'tutorial.md') {
    $source = Get-Item -LiteralPath (Join-Path $SourceRoot "docs/$file") -Force
    if ($source.PSIsContainer -or ($source.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected a regular documentation file.'
    }
    $to = Join-Path $Destination "docs/$file"
    [void][IO.Directory]::CreateDirectory((Split-Path $to -Parent))
    Copy-Item -LiteralPath $source.FullName -Destination $to
}
