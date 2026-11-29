function Get-BridgeAudioInventory {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$HostExecutable)

    $hostPath = (Get-Item -LiteralPath $HostExecutable -ErrorAction Stop).FullName
    $encoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        $json = & $hostPath --list-devices
        if ($LASTEXITCODE -ne 0) { throw 'The audio host could not list Windows devices.' }
        $inventory = ($json -join "`n") | ConvertFrom-Json -ErrorAction Stop
    } finally {
        [Console]::OutputEncoding = $encoding
    }
    if ($null -eq $inventory -or $null -eq $inventory.PSObject.Properties['inputs'] -or
        $null -eq $inventory.PSObject.Properties['outputs']) {
        throw 'The audio host returned an invalid device inventory.'
    }
    return $inventory
}

function Get-BridgeCablePairs {
    [CmdletBinding()]
    param([Parameter(Mandatory)][object]$Inventory)

    foreach ($id in @('CABLE', 'CABLE-A', 'CABLE-B', 'CABLE-C', 'CABLE-D', 'Hi-Fi Cable')) {
        $escaped = [regex]::Escape($id)
        $playback = @($Inventory.outputs | Where-Object { $_.name -match "^$escaped\s+Input(?:\s+\(|$)" })
        $recording = @($Inventory.inputs | Where-Object { $_.name -match "^$escaped\s+Output(?:\s+\(|$)" })
        if ($playback.Count -eq 1 -and $recording.Count -eq 1) {
            [pscustomobject]@{ Id = $id; Playback = $playback[0]; Recording = $recording[0] }
        }
    }
}
