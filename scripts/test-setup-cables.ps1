$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'setup-cables.ps1')

function Assert-CableTest($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function New-TestDevice([string]$Name) {
    [pscustomobject]@{ name = $Name; sample_rate = 48000 }
}

$baseInventory = [pscustomobject]@{
    inputs = @(New-TestDevice 'CABLE Output (VB-Audio Virtual Cable)')
    outputs = @(
        New-TestDevice 'CABLE In 16ch (VB-Audio Virtual Cable)'
        New-TestDevice 'CABLE Input (VB-Audio Virtual Cable)'
    )
}
$pairs = @(Get-BridgeCablePairs -Inventory $baseInventory)
Assert-CableTest ($pairs.Count -eq 1 -and $pairs[0].Id -eq 'CABLE') 'The 16-channel endpoint was counted as another cable.'
Assert-CableTest ($pairs[0].Playback.name -like 'CABLE Input*') 'The primary playback endpoint was not selected.'

$duplexInventory = [pscustomobject]@{
    inputs = $baseInventory.inputs + @(New-TestDevice 'CABLE-A Output (VB-Audio Cable A)')
    outputs = $baseInventory.outputs + @(New-TestDevice 'CABLE-A Input (VB-Audio Cable A)')
}
$pairs = @(Get-BridgeCablePairs -Inventory $duplexInventory)
Assert-CableTest (($pairs.Id -join ',') -eq 'CABLE,CABLE-A') 'A separate A cable was not detected.'

$hiFiInventory = [pscustomobject]@{
    inputs = $baseInventory.inputs + @(New-TestDevice 'Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)')
    outputs = $baseInventory.outputs + @(New-TestDevice 'Hi-Fi Cable Input (VB-Audio Hi-Fi Cable)')
}
$hiFiPairs = @(Get-BridgeCablePairs -Inventory $hiFiInventory)
Assert-CableTest (($hiFiPairs.Id -join ',') -eq 'CABLE,Hi-Fi Cable') 'The Hi-Fi driver was not detected as a distinct cable.'

$partialInventory = [pscustomobject]@{
    inputs = $baseInventory.inputs
    outputs = $duplexInventory.outputs
}
Assert-CableTest (@(Get-BridgeCablePairs -Inventory $partialInventory).Count -eq 1) 'An unpaired A endpoint was counted as usable.'

$hiFiWithoutOutput = [pscustomobject]@{ inputs = $baseInventory.inputs; outputs = $hiFiInventory.outputs }
Assert-CableTest (@(Get-BridgeCablePairs -Inventory $hiFiWithoutOutput).Count -eq 1) 'An unpaired Hi-Fi endpoint was counted as usable.'

$noCables = [pscustomobject]@{ inputs = @(New-TestDevice 'Microphone'); outputs = @(New-TestDevice 'Speakers') }
Assert-CableTest (@(Get-BridgeCablePairs -Inventory $noCables).Count -eq 0) 'An app-only install must report zero pairs without virtual cables.'

$setupSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../setup.ps1') -Raw
$cableSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'setup-cables.ps1') -Raw
Assert-CableTest (($setupSource + $cableSource) -notmatch '(?i)Invoke-WebRequest|Invoke-RestMethod|Expand-Archive|ExtractToDirectory|-Verb\s+RunAs|InstallCables|OfferCables') 'Setup must keep external driver download and elevation in the separate vendor step.'

$installerSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'voice-installer.nsi') -Raw
Assert-CableTest ($installerSource -match '(?ms)^\s*done:\s+StrCmp \$2 "-CheckOnly" finish\s+IfSilent finish\s+MessageBox[^\r\n]+\s+ExecShell "open" "https://vb-audio\.com/Cable/"') 'Only the successful interactive app setup can offer the official driver page.'

Write-Host 'Cable setup regression checks passed.'
