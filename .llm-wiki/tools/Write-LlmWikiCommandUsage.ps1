[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Command,
    [Parameter(Mandatory)][ValidateSet('operator','automation')][string]$Source,
    [Parameter(Mandatory)][string]$UsageRoot
)

# One local aggregate per UTC month. No request text, argument values, caller
# paths, session IDs or individual event timestamps are retained.
$ErrorActionPreference = 'Stop'
$registry = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../policies/command-registry.json') -Raw | ConvertFrom-Json
$name = $Command.ToLowerInvariant()
if ($name -cnotin ($registry.tiers | Where-Object id -eq 'experimental').commands) { return }
. (Join-Path $PSScriptRoot 'LlmWikiJson.ps1')
$sourceKey = $Source.ToLowerInvariant()
$null = [IO.Directory]::CreateDirectory($UsageRoot)
$path = Join-Path $UsageRoot ([DateTime]::UtcNow.ToString('yyyy-MM', [Globalization.CultureInfo]::InvariantCulture) + '.json')
$lease = $null
$timer = [Diagnostics.Stopwatch]::StartNew()
while ($timer.ElapsedMilliseconds -lt 2000) {
    try {
        $lease = [IO.File]::Open("$path.lock", 'OpenOrCreate', 'ReadWrite', 'None')
        break
    } catch [IO.IOException] { Start-Sleep -Milliseconds 15 }
}
if ($null -eq $lease) { throw 'Command usage file is busy.' }
try {
    $counts = if ([IO.File]::Exists($path)) {
        [IO.File]::ReadAllText($path) | ConvertFrom-Json -AsHashtable
    } else {
        @{ operator = @{}; automation = @{} }
    }
    $counts[$sourceKey][$name] = [long]$counts[$sourceKey][$name] + 1
    Write-LlmWikiTextFileAtomically -Path $path -Content ($counts | ConvertTo-Json -Depth 3)
} finally {
    $lease.Dispose()
}
